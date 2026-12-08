import type {
  AnalyzeTurnResult,
  KnowledgeGap,
  TurnChanges,
} from "@handovr/contracts";
import { gapPriority } from "./analysis-context.js";
import {
  businessProcessDiscoveryProfile,
  type DiscoveryDimensionId,
} from "./profile.js";
import type { DiscoveryQuestion } from "./runtime-types.js";
import type { AuthoritativeTurnContext } from "./turn-application.js";

function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019]/gu, "'")
    .trim()
    .replace(/[.!,?]+$/u, "")
    .replace(/,\s+please$/u, " please")
    .replace(/^please,\s+/u, "please ")
    .replace(/\s+/gu, " ");
}

export function explicitStop(text: string): boolean {
  const answer = normalize(text);
  const command =
    /^(?:please )?(?:stop|end)(?: the (?:interview|call|session))?(?: now| here)?(?: please)?$/u;
  const leave =
    /^(?:that(?:'s| is) (?:all|enough)(?: for now)?|i (?:need|have) to go|i (?:want|would like) to (?:stop|end (?:the interview|the call))(?: now)?|i'd like to stop(?: now)?|i don't want to continue|(?:we can|can we) stop(?: now| here)?)$/u;
  const finalDirection =
    /[.!?;]\s+(?:please )?(?:stop|end) the (?:interview|call|session)(?: now| here)?(?: please)?$/u;
  return (
    command.test(answer) || leave.test(answer) || finalDirection.test(answer)
  );
}

export function unknownAnswer(text: string): boolean {
  const answer = normalize(text);
  return (
    !/\b(?:but|however|although)\b/u.test(answer) &&
    /^(?:i (?:do not|don't) know|i(?:'m| am) not sure|no idea|i (?:cannot|can't) say)(?: (?:who|what|whether|when|where|why|how) [^.!?;]+)?$/u.test(
      answer,
    )
  );
}

const dimensionQuestions: Record<DiscoveryDimensionId, string> = {
  purpose: "What is the purpose of this process?",
  trigger: "What usually starts this process?",
  inputs: "What information do people need to start?",
  outputs: "What does the process produce?",
  activities: "What happens next in the process?",
  actors: "Who takes part in this process?",
  decisions: "What is the main decision someone needs to make?",
  rules: "What rule governs how this process is handled?",
  exceptions: "When does the process follow a different path?",
  dependencies: "Which system or team does this process rely on?",
  controls: "What check helps catch mistakes?",
  ownership: "Who is responsible for the overall process?",
};

function gapQuestion(gap: KnowledgeGap): DiscoveryQuestion {
  const speech = gap.followUpQuestion.trim();
  const simple =
    speech.length <= 160 &&
    /^(?:who|what|which|when|where|how|why|can|could|does|do|is|are|would)\s/iu.test(
      speech,
    ) &&
    /^[^?.!;:<>{}[\]\p{Cc}]+\?$/u.test(speech) &&
    !/\b(?:and|also)\s+(?:who|what|which|when|where|how|why|can|could|do|does|is|are)\b/iu.test(
      speech,
    ) &&
    !/\b(?:claim|turn|gap|proposal|interview|project):/iu.test(speech);
  return {
    key: gap.id,
    intent: "resolve_gap",
    speech: simple ? speech : dimensionQuestions[gap.dimensionId],
  };
}

export function discoveryClosure(
  context: AuthoritativeTurnContext,
  committed: TurnChanges,
): boolean {
  if ((committed.discovery.coverageScore ?? 0) < 80) return false;
  const changed = new Set(committed.gaps.map((gap) => gap.id));
  return (
    ![
      ...context.gaps.filter((gap) => !changed.has(gap.id)),
      ...committed.gaps,
    ].some((gap) => gap.status === "open" && gap.priority === "critical") &&
    ![...context.contradictions, ...committed.contradictions].some(
      (item) => item.resolutionStatus === "open",
    )
  );
}

export function selectQuestion(
  context: AuthoritativeTurnContext,
  committed: TurnChanges,
  proposal: AnalyzeTurnResult,
  history: readonly string[],
): DiscoveryQuestion | undefined {
  const used = new Set(history);
  const candidates: DiscoveryQuestion[] = [];
  if (proposal.proposedNextAction === "request_clarification") {
    candidates.push({
      key: "clarify:answer",
      intent: "clarify",
      speech: "Could you be more specific about what happened?",
    });
  }
  for (const item of [...context.contradictions, ...committed.contradictions]) {
    if (item.resolutionStatus === "open")
      candidates.push({
        key: item.id,
        intent: "investigate_contradiction",
        speech: "Which of those accounts applies in this situation?",
      });
  }
  const changed = new Set(committed.gaps.map((gap) => gap.id));
  const gaps = [
    ...context.gaps.filter((gap) => !changed.has(gap.id)),
    ...committed.gaps,
  ]
    .filter((gap) => gap.status === "open")
    .sort(
      (a, b) =>
        gapPriority[a.priority] - gapPriority[b.priority] ||
        (a.id < b.id ? -1 : Number(a.id > b.id)),
    );
  const criticalClaimIds = new Set(
    gaps
      .filter((gap) => gap.priority === "critical")
      .flatMap((gap) => gap.relatedClaimIds),
  );
  const allClaims = [...context.claims, ...committed.claims];
  for (const claim of allClaims) {
    if (
      claim.type === "business_rule" &&
      ["draft", "clarification_requested"].includes(claim.reviewStatus) &&
      !allClaims.some((item) => item.supersedesClaimId === claim.id) &&
      !proposal.confirmedClaimIds.includes(claim.id) &&
      (criticalClaimIds.has(claim.id) || claim.uncertainty)
    )
      candidates.push({
        key: claim.id,
        intent: "confirm",
        speech: "Could you confirm exactly when that rule applies?",
      });
  }
  const exception = committed.claims.find(
    (claim) => claim.type === "exception",
  );
  const exceptionGap = gaps.find(
    (gap) => gap.dimensionId === "exceptions" && !used.has(gap.id),
  );
  if (exception && exceptionGap)
    candidates.push({
      ...gapQuestion(exceptionGap),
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
      speech: "When does that exception apply?",
    });

  candidates.push(
    ...gaps.filter((gap) => gapPriority[gap.priority] < 2).map(gapQuestion),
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
        speech: dimensionQuestions[id],
      });
  }
  candidates.push(
    ...gaps.filter((gap) => gapPriority[gap.priority] >= 2).map(gapQuestion),
  );
  return candidates.find(
    (candidate) =>
      !used.has(candidate.key) &&
      !used.has("wording:" + normalize(candidate.speech)),
  );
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
