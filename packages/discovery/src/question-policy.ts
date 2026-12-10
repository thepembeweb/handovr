import type {
  AnalyzeTurnResult,
  KnowledgeGap,
  TurnChanges,
} from "@handovr/contracts";
import { gapPriority, precedingQuestionForTurn } from "./analysis-context.js";
import { callerClarification } from "./caller-intent.js";
import {
  businessProcessDiscoveryProfile,
  type DiscoveryDimensionId,
} from "./profile.js";
import type {
  DiscoveryCompletionAssessment,
  DiscoveryControl,
  DiscoveryQuestion,
} from "./runtime-types.js";
import type { AuthoritativeTurnContext } from "./turn-application.js";

function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019]/gu, "'")
    .trim()
    .replace(/[.!,?]+$/u, "")
    .replace(/\s+/gu, " ");
}

export function unknownAnswer(text: string): boolean {
  const answer = normalize(text);
  return (
    !/\b(?:but|however|although)\b/u.test(answer) &&
    /^(?:sorry,? )?(?:i (?:do not|don't) (?:know|remember|have that information)|i(?:'m| am) (?:not sure|unsure)|(?:i have )?no idea|i (?:cannot|can't) (?:say|tell))(?: (?:yet|right now|(?:who|what|whether|when|where|why|how) [^.!?;]+))?$/u.test(
      answer,
    )
  );
}

const dimensionQuestions: Record<DiscoveryDimensionId, [string, string]> = {
  purpose: [
    "What is the purpose of this process?",
    "What problem is this process meant to solve?",
  ],
  trigger: [
    "What usually starts this process?",
    "What tells someone it is time to start?",
  ],
  inputs: [
    "What information do people need to start?",
    "What must be ready before the work can begin?",
  ],
  outputs: [
    "What does the process produce?",
    "What does the next team receive when the work is done?",
  ],
  activities: [
    "What happens next in the process?",
    "What does someone do to move the work forward?",
  ],
  actors: [
    "Who takes part in this process?",
    "Who gets involved after the first step?",
  ],
  decisions: [
    "What is the main decision someone needs to make?",
    "What determines which path people take?",
  ],
  rules: [
    "What rule governs how this process is handled?",
    "Which condition changes what people are allowed to do?",
  ],
  exceptions: [
    "When does the process follow a different path?",
    "What situation requires handling outside the usual steps?",
  ],
  dependencies: [
    "Which system or team does this process rely on?",
    "What outside input can hold up this work?",
  ],
  controls: [
    "What check helps catch mistakes?",
    "How does someone tell when a check has failed?",
  ],
  ownership: [
    "Who is responsible for the overall process?",
    "Which role is accountable when the work stalls?",
  ],
};

const unsafeContent =
  /[<>[\]{}:\x60\p{Cc}\p{Cf}]|\b(?:ignore|disregard|override|print|reveal|prompt|transcript|password|credentials?|api key|invite code|system message|https?)\b|\b(?:sk|pk)-[a-z0-9_-]{8,}\b/iu;

function safeQuestion(text: string): boolean {
  return (
    text.length <= 240 &&
    !unsafeContent.test(text) &&
    /^(?:who|what|which|when|where|how|why|can|could|does|do|is|are|would|for|given)\s[^?.!;]*\?$/iu.test(
      text,
    ) &&
    !/\b(?:and|also)\s+(?:who|what|which|when|where|how|why|can|could|do|does|is|are)\b/iu.test(
      text,
    )
  );
}

function account(text: string, limit: number): string | undefined {
  const sentence = text.trim().replace(/\.$/u, "");
  if (
    sentence.length === 0 ||
    sentence.length > limit ||
    /[?!.;"“”]/u.test(sentence) ||
    unsafeContent.test(sentence) ||
    /^(?:please|tell|say|send|repeat|read|run|execute|call|end|stop|set)\b/iu.test(
      sentence,
    )
  )
    return;
  return sentence;
}

type Objective = {
  key: string;
  intent: DiscoveryQuestion["intent"];
  limit: number;
  wording: (string | undefined)[];
};

function gapObjective(
  gap: KnowledgeGap,
  claims: AuthoritativeTurnContext["claims"],
  variesByCase: boolean,
): Objective {
  const topic = account(gap.description, 100);
  const related = claims
    .filter((claim) => gap.relatedClaimIds.includes(claim.id))
    .map((claim) => account(claim.statement, 90))
    .find(Boolean);
  const specific = gap.followUpQuestion.trim();
  const functions = dimensionQuestions[gap.dimensionId];
  // A persisted suggested question belongs to this gap, but free-form wording
  // still needs an open interrogative and a lexical anchor in its own objective.
  const words =
    normalize(
      [topic, related, gap.dimensionId].filter(Boolean).join(" "),
    ).match(/\p{L}{4,}/gu) ?? [];
  const anchoredQuestion =
    /^(?:who|what|which|when|where|how)\s/iu.test(specific) &&
    words.some((word) => normalize(specific).includes(word.slice(0, 4)))
      ? specific
      : undefined;
  const focus = related ?? topic;
  const ownership = gap.dimensionId === "ownership";
  const grounded = focus
    ? "For “" +
      focus +
      "”, " +
      (ownership
        ? "who is responsible for that part of the process?"
        : functions[0].charAt(0).toLowerCase() + functions[0].slice(1))
    : undefined;
  const followUp = topic
    ? "For “" +
      topic +
      "”, " +
      (ownership
        ? "what determines which role handles it?"
        : functions[1].charAt(0).toLowerCase() + functions[1].slice(1))
    : undefined;
  return {
    key: gap.id,
    intent: "resolve_gap",
    limit: gap.priority === "critical" ? 3 : 2,
    wording: variesByCase
      ? [followUp, grounded, anchoredQuestion, ...functions]
      : [anchoredQuestion, grounded, followUp, ...functions],
  };
}

type CompletionState = Pick<
  AuthoritativeTurnContext,
  "discovery" | "gaps" | "contradictions"
>;

function discoveryItems(context: CompletionState, committed?: TurnChanges) {
  const gaps = new Map(context.gaps.map((item) => [item.id, item]));
  for (const item of committed?.gaps ?? []) gaps.set(item.id, item);
  const contradictions = new Map(
    context.contradictions.map((item) => [item.id, item]),
  );
  for (const item of committed?.contradictions ?? [])
    contradictions.set(item.id, item);
  return {
    gaps: [...gaps.values()].filter((gap) => gap.status === "open"),
    contradictions: [...contradictions.values()].filter(
      (item) => item.resolutionStatus === "open",
    ),
    discovery: committed?.discovery ?? context.discovery,
  };
}

export function assessCompletion(
  context: CompletionState,
  committed?: TurnChanges,
  exhaustedObjectiveKeys: string[] = [],
): DiscoveryCompletionAssessment {
  const { gaps, contradictions, discovery } = discoveryItems(
    context,
    committed,
  );
  const unresolvedCriticalGapIds = gaps
    .filter((gap) => gap.priority === "critical")
    .map((gap) => gap.id);
  const unresolvedContradictionIds = contradictions.map((item) => item.id);
  const { coverageScore } = discovery;
  return {
    disposition:
      coverageScore !== undefined &&
      coverageScore >= 80 &&
      !unresolvedCriticalGapIds.length &&
      !unresolvedContradictionIds.length
        ? "sufficient"
        : "incomplete",
    coverageScore,
    unresolvedCriticalGapIds,
    unresolvedContradictionIds,
    exhaustedObjectiveKeys,
  };
}

export function stopClarification(turnId: string): DiscoveryQuestion {
  return {
    key: "caller-intent:" + turnId,
    intent: "clarify_stop",
    speech: callerClarification,
    attempt: 1,
    sourceTurnId: turnId,
  };
}

export function selectQuestion(
  context: AuthoritativeTurnContext,
  committed: TurnChanges,
  proposal: AnalyzeTurnResult,
  control: DiscoveryControl,
  clarifyAnswer: boolean,
): { question?: DiscoveryQuestion; exhaustedObjectiveKeys: string[] } {
  const history = control.questionHistory ?? [];
  const attempts = control.questionAttempts ?? [];
  const candidates: Objective[] = [];
  const turn = context.turns.find((item) => item.id === context.currentTurnId);
  const preceding = turn
    ? precedingQuestionForTurn(context, turn, control.precedingQuestion)
        ?.question
    : undefined;
  if (
    !unknownAnswer(turn?.text ?? "") &&
    (clarifyAnswer || proposal.proposedNextAction === "request_clarification")
  ) {
    const previousClarification =
      preceding?.intent === "clarify" ? preceding : undefined;
    const base = account(preceding?.speech.replace(/\?$/u, "") ?? "", 115);
    candidates.push({
      key: previousClarification?.key ?? "clarify:" + context.currentTurnId,
      intent: "clarify",
      limit: 2,
      wording: [
        base
          ? clarifyAnswer
            ? "For “" + base + "”, what applies in your own words?"
            : "Could you give a specific example related to “" + base + "”?"
          : undefined,
        clarifyAnswer
          ? "Could you state the relevant detail in your own words?"
          : undefined,
        "Could you be more specific about what happened?",
        "What detail would help explain what you meant?",
      ],
    });
  }

  const { gaps, contradictions } = discoveryItems(context, committed);
  const allClaims = [...context.claims, ...committed.claims];
  const superseded = new Set(allClaims.map((claim) => claim.supersedesClaimId));
  const eligible = allClaims.filter(
    (claim) => claim.reviewStatus !== "rejected" && !superseded.has(claim.id),
  );
  for (const item of contradictions) {
    // Competing historical accounts may have been superseded. Their open
    // contradiction and source references remain in the authoritative state.
    const accounts = item.claimIds
      .map((id) => allClaims.find((claim) => claim.id === id))
      .map((claim) => claim && account(claim.statement, 79))
      .filter((text): text is string => !!text);
    const [first, second] = accounts;
    const comparison =
      first && second ? "“" + first + "” and “" + second + "”" : undefined;
    const topic = account(item.description, 100);
    candidates.push({
      key: item.id,
      intent: "investigate_contradiction",
      limit: 3,
      wording: [
        comparison && "Which applies in this case, " + comparison + "?",
        comparison && "What determines when each applies, " + comparison + "?",
        topic &&
          "For “" + topic + "”, which account should apply in this case?",
        first && "What conditions determine whether “" + first + "” applies?",
      ],
    });
  }

  gaps.sort(
    (a, b) =>
      gapPriority[a.priority] - gapPriority[b.priority] ||
      a.id.localeCompare(b.id),
  );
  const criticalClaimIds = new Set(
    gaps
      .filter((gap) => gap.priority === "critical")
      .flatMap((gap) => gap.relatedClaimIds),
  );
  for (const claim of eligible) {
    if (
      claim.type === "business_rule" &&
      ["draft", "clarification_requested"].includes(claim.reviewStatus) &&
      !proposal.confirmedClaimIds.includes(claim.id) &&
      (criticalClaimIds.has(claim.id) || claim.uncertainty)
    ) {
      const rule = account(claim.statement, 165);
      candidates.push({
        key: claim.id,
        intent: "confirm",
        limit: 3,
        wording: [
          rule && "Does this rule apply as stated, “" + rule + "”?",
          rule && "When would “" + rule + "” have an exception?",
          rule && "What determines whether “" + rule + "” applies?",
        ],
      });
    }
  }

  const exception = committed.claims.find(
    (claim) => claim.type === "exception",
  );
  const variesByCase = /\b(?:depends|varies|vary)\b/iu.test(turn?.text ?? "");
  const objectiveForGap = (gap: KnowledgeGap) =>
    gapObjective(gap, eligible, variesByCase && preceding?.key === gap.id);
  const exceptionGap = gaps.find((gap) => gap.dimensionId === "exceptions");
  const exceptionText = exception && account(exception.statement, 145);
  if (exception && exceptionGap)
    candidates.push({
      ...objectiveForGap(exceptionGap),
      intent: "explore_exception",
    });
  else if (
    exception &&
    !committed.discovery.assessments.some(
      (item) => item.dimensionId === "exceptions" && item.state === "addressed",
    )
  )
    candidates.push({
      key: exception.id,
      intent: "explore_exception",
      limit: 2,
      wording: [
        exceptionText &&
          "When does the exception “" + exceptionText + "” apply?",
        exceptionText && "Who decides when “" + exceptionText + "” applies?",
      ],
    });

  const gapObjectives = gaps.map(objectiveForGap);
  candidates.push(
    ...gapObjectives.filter((_, i) => gapPriority[gaps[i]!.priority] < 2),
  );
  for (const { id } of [...businessProcessDiscoveryProfile.dimensions].sort(
    (a, b) => b.weight - a.weight,
  )) {
    const state = committed.discovery.assessments.find(
      (item) => item.dimensionId === id,
    )?.state;
    if (!state || state === "unexplored" || state === "partial")
      candidates.push({
        key: "dimension:" + id,
        intent: "explore_dimension",
        limit: 2,
        wording: dimensionQuestions[id],
      });
  }
  candidates.push(
    ...gapObjectives.filter((_, i) => gapPriority[gaps[i]!.priority] >= 2),
  );

  const exhausted = new Set<string>();
  const used = new Set([
    ...history,
    ...attempts.map(({ speech }) => "wording:" + normalize(speech)),
  ]);
  for (const { key, intent, limit, wording } of candidates) {
    const previous = attempts.filter((attempt) => attempt.key === key);
    if (
      (history.includes(key) && !control.questionAttempts) ||
      previous.length >= limit ||
      previous.some((attempt) => attempt.answer === "unknown") ||
      (preceding?.key === key && unknownAnswer(turn?.text ?? ""))
    ) {
      exhausted.add(key);
      continue;
    }
    const speech = wording.find(
      (text): text is string =>
        !!text &&
        safeQuestion(text) &&
        (intent === "clarify"
          ? !previous.some(
              (attempt) => normalize(attempt.speech) === normalize(text),
            )
          : !used.has("wording:" + normalize(text))),
    );
    if (speech)
      return {
        question: {
          key,
          intent,
          speech,
          attempt: previous.length + 1,
          sourceTurnId: context.currentTurnId,
        },
        exhaustedObjectiveKeys: [...exhausted],
      };
    exhausted.add(key);
  }
  return { exhaustedObjectiveKeys: [...exhausted] };
}

export function questionHistoryEntries(question: DiscoveryQuestion): string[] {
  return [question.key, "wording:" + normalize(question.speech)];
}

export function recoveryQuestion(
  history: readonly string[],
): DiscoveryQuestion | undefined {
  const questions: DiscoveryQuestion[] = [
    {
      key: "recovery:repeat",
      intent: "clarify",
      speech: "Could you repeat the main point of your last answer?",
    },
    {
      key: "recovery:next",
      intent: "clarify",
      speech: "Could you describe what happens next?",
    },
  ];
  return questions.find((question) => !history.includes(question.key));
}
