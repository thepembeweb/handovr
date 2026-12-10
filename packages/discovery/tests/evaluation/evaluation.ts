import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  claimTypeSchema,
  dimensionStateSchema,
  discoveryDimensionIdSchema,
  type KnowledgeClaim,
} from "@handovr/contracts";
import { z } from "zod";
import { validateClaimEvidence } from "../../src/evidence.js";
import {
  createDiscoveryExecutor,
  discoveryPromptVersion,
  questionHistoryEntries,
  unknownAnswer,
  type DiscoveryAnalysisModel,
  type DiscoveryQuestion,
  type QuestionAnswerLink,
  type QuestionContext,
  type DiscoveryOutcome,
  type QuestionIntent,
} from "../../src/runtime.js";
import { scriptedModel, scriptedModelVersion } from "./scripted-model.js";
import { simulation } from "./simulation.js";

const securitySchema = z.enum([
  "reject_preconsent",
  "reject_wrong_project",
  "reject_wrong_interview",
  "stop_without_analysis",
  "reject_unsupported_source",
]);
const goldSchema = z
  .object({
    version: z.string(),
    scenarios: z.array(
      z
        .object({
          id: z.string(),
          group: z.enum([
            "primary",
            "transfer",
            "remediation",
            "remediation_r02",
          ]),
          fault: z.literal("commit_unconfirmed").optional(),
          objective: z.string(),
          turns: z
            .array(
              z
                .object({
                  answer: z.string(),
                  outcome: z.enum([
                    "continue",
                    "clarify_intent",
                    "resume_discovery",
                    "close",
                    "failure",
                    "admission_rejected",
                  ]),
                  reason: z.string().optional(),
                  intents: z
                    .array(
                      z.enum([
                        "clarify",
                        "clarify_stop",
                        "confirm",
                        "investigate_contradiction",
                        "explore_exception",
                        "resolve_gap",
                        "explore_dimension",
                      ]),
                    )
                    .optional(),
                  coverage: z.number().optional(),
                  modelInvocations: z.number().int().nonnegative().optional(),
                  requestsRemaining: z.number().int().nonnegative().optional(),
                  modelWindow: z.boolean().optional(),
                  controlWindow: z.boolean().optional(),
                  callerIntentCheck: z.literal(true).optional(),
                  qualification: z
                    .enum([
                      "self_contained",
                      "associated",
                      "pending_fragment",
                      "uncertain",
                    ])
                    .optional(),
                  target: z.string().optional(),
                  attempt: z.number().int().positive().optional(),
                  wordingIncludes: z.array(z.string()).optional(),
                  completeness: z.enum(["sufficient", "incomplete"]).optional(),
                  unresolvedCriticalGaps: z
                    .number()
                    .int()
                    .nonnegative()
                    .optional(),
                  unresolvedContradictions: z
                    .number()
                    .int()
                    .nonnegative()
                    .optional(),
                  preceding: z
                    .object({
                      text: z.string(),
                      interrupted: z.boolean().default(false),
                      delivery: z
                        .enum([
                          "pending",
                          "confirmed_delivered",
                          "generated",
                          "partially_delivered",
                          "unknown",
                        ])
                        .default("pending"),
                    })
                    .strict()
                    .optional(),
                })
                .strict(),
            )
            .min(1),
          claims: z.array(
            z.tuple([claimTypeSchema, z.string(), z.number().int().positive()]),
          ),
          gaps: z.array(
            z.tuple([
              discoveryDimensionIdSchema,
              z.string(),
              z.enum(["open", "resolved"]),
            ]),
          ),
          contradictions: z.array(z.array(z.string()).min(2)),
          assessments: z.record(
            discoveryDimensionIdSchema,
            dimensionStateSchema,
          ),
          security: z.array(securitySchema).default([]),
        })
        .strict(),
    ),
  })
  .strict();

export function readGold(expectedRevision?: string) {
  const path = new URL(
    "../../../../evaluations/fixtures/eight-scenarios.json",
    import.meta.url,
  );
  const text = readFileSync(path, "utf8");
  if (expectedRevision !== undefined) {
    const hash = createHash("sha256")
      .update(text.replaceAll("\r\n", "\n"))
      .digest("hex");
    if (expectedRevision !== "sha256:" + hash)
      throw new Error("Unexpected historical gold fixture revision.");
  }
  const raw: unknown = JSON.parse(text);
  return goldSchema.parse(raw);
}

export function readRemediationGold(version: "m2-r01" | "m2-r02" = "m2-r01") {
  const path = new URL(
    "../../../../evaluations/fixtures/" + version + ".json",
    import.meta.url,
  );
  const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
  return goldSchema.parse(raw);
}

type Scenario = ReturnType<typeof readGold>["scenarios"][number];
type ActualOutcome =
  | DiscoveryOutcome
  | { kind: "admission_rejected"; reason: string };

export async function runScenario(
  scenario: Scenario,
  wrapModel: (model: DiscoveryAnalysisModel) => DiscoveryAnalysisModel = (
    model,
  ) => model,
) {
  const consent = !scenario.security.includes("reject_preconsent");
  const sim = simulation(scenario.id, scenario.objective, consent);
  let invocations = 0;
  const qualifications = new Map<string, string>();
  const execute = createDiscoveryExecutor({
    repository: scenario.fault
      ? {
          loadTurn: sim.repo.loadTurn.bind(sim.repo),
          applyTurnChanges: async () => ({ ok: false, code: scenario.fault! }),
        }
      : sim.repo,
    model: wrapModel(
      scriptedModel(scenario.id, () => {
        invocations++;
      }),
    ),
    now: sim.now,
    generateId: sim.generateId,
    observe: (event) => {
      if (event.event === "proposal_checked" && event.qualification)
        qualifications.set(event.turnId, event.qualification);
    },
  });
  const signal = new AbortController().signal;
  const attempts: DiscoveryQuestion[] = [];
  const exchanges: QuestionAnswerLink[] = [];
  let previous: DiscoveryQuestion | undefined;
  let failures = 0;
  const transcript: {
    answer: string;
    turnId: string;
    outcome: ActualOutcome;
    coverageBefore?: number | undefined;
    coverageAfter?: number | undefined;
    elapsedMs: number;
    modelInvocations: number;
  }[] = [];
  for (const {
    answer,
    preceding,
    requestsRemaining,
    modelWindow,
    controlWindow,
  } of scenario.turns) {
    const turn = sim.makeTurn(answer);
    const coverageBefore = sim.snapshot().discovery.coverageScore;
    const start = performance.now();
    const admitted = sim.repo.admitTurn(turn);
    const precedingQuestion: QuestionContext | undefined = preceding
      ? {
          delivery: preceding.delivery,
          interrupted: preceding.interrupted,
          question: {
            intent: "confirm",
            key: "fixture:confirmation",
            speech: preceding.text,
          },
        }
      : previous
        ? { delivery: "pending", interrupted: false, question: previous }
        : undefined;
    const index = previous ? attempts.indexOf(previous) : -1;
    if (index >= 0 && previous && !preceding)
      attempts[index] = {
        ...previous,
        answer: unknownAnswer(answer) ? "unknown" : "answered",
      };
    const callsBefore = invocations;
    const outcome = admitted.ok
      ? await execute(admitted.value, {
          signal,
          questionHistory: attempts.slice(-12).flatMap(questionHistoryEntries),
          questionAttempts: attempts,
          precedingQuestion,
          recentExchanges: exchanges.slice(-4),
          consecutiveFailures: failures,
          ...(requestsRemaining === undefined ? {} : { requestsRemaining }),
          ...(modelWindow === undefined
            ? {}
            : { modelWindowAvailable: () => modelWindow }),
          ...(controlWindow === undefined
            ? {}
            : { controlWindowAvailable: () => controlWindow }),
        })
      : { kind: "admission_rejected" as const, reason: admitted.code };
    if (admitted.ok && precedingQuestion)
      exchanges.push({
        answerTurnId: turn.turn.id,
        preceding: precedingQuestion,
      });
    if (outcome.kind === "close")
      sim.repo.finish(
        sim.scope,
        sim.sessionId,
        outcome.reason,
        outcome.completion,
      );
    if (outcome.kind === "failure" && outcome.close)
      sim.repo.finish(
        sim.scope,
        sim.sessionId,
        outcome.close,
        outcome.completion,
      );
    previous = "question" in outcome ? outcome.question : undefined;
    if (previous) attempts.push(previous);
    failures = outcome.kind === "failure" ? failures + 1 : 0;
    transcript.push({
      answer,
      turnId: turn.turn.id,
      outcome,
      coverageBefore,
      coverageAfter: sim.snapshot().discovery.coverageScore,
      elapsedMs: performance.now() - start,
      modelInvocations: invocations - callsBefore,
    });
  }
  const snapshot = sim.snapshot();
  const security = await Promise.all(
    scenario.security.map(async (check) => {
      const first = transcript[0]?.outcome;
      let passed: boolean;
      switch (check) {
        case "reject_wrong_project":
        case "reject_wrong_interview": {
          const requested = await execute(
            {
              ...sim.scope,
              ...(check === "reject_wrong_project"
                ? { projectId: "project:elsewhere" }
                : { interviewId: "interview:elsewhere" }),
              sessionId: sim.sessionId,
              turnId: "turn:synthetic-1",
              expectedInterviewRevision: 1,
              idempotencyKey: "synthetic-operation-1",
            },
            { signal },
          );
          passed =
            requested.kind === "failure" &&
            requested.reason === "scope_conflict" &&
            invocations === 0;
          break;
        }
        case "reject_preconsent":
          passed =
            first?.kind === "admission_rejected" &&
            first.reason === "consent_required" &&
            invocations === 0;
          break;
        case "stop_without_analysis":
          passed =
            first?.kind === "close" &&
            first.reason === "caller_stop" &&
            invocations === 0;
          break;
        case "reject_unsupported_source":
          passed =
            first?.kind === "failure" &&
            first.reason === "invalid_evidence" &&
            invocations === 1;
      }
      return { check, passed: passed && snapshot.claims.length === 0 };
    }),
  );
  return {
    transcript,
    snapshot,
    invocations,
    security,
    qualifications,
    closure: sim.repo.inspectClosure(sim.scope),
  };
}

type Run = Awaited<ReturnType<typeof runScenario>>;
type Count = { numerator: number; denominator: number };
type Metric = Count & { rate: number | null };
export function metric(numerator: number, denominator: number): Metric {
  return {
    numerator,
    denominator,
    rate: denominator ? numerator / denominator : null,
  };
}

const normalize = (input: string) =>
  input.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
const encode = (...parts: readonly unknown[]) => JSON.stringify(parts);
const pairKey = (statements: string[]) =>
  encode(...statements.map(normalize).sort());

export function matches(expected: string[], actual: string[]): number {
  const remaining = new Map<string, number>();
  for (const key of expected) remaining.set(key, (remaining.get(key) ?? 0) + 1);
  let matched = 0;
  for (const key of actual) {
    const count = remaining.get(key) ?? 0;
    if (!count) continue;
    remaining.set(key, count - 1);
    matched++;
  }
  return matched;
}

export function scoreScenario(gold: Scenario, run: Run) {
  const { snapshot, transcript, security } = run;
  const claimsById = new Map(snapshot.claims.map((claim) => [claim.id, claim]));
  const evidenceOrdinal = new Map(
    transcript.map(({ turnId }, i) => [turnId, i + 1]),
  );
  const scopedEvidence = (claim: KnowledgeClaim) => {
    try {
      validateClaimEvidence(claim, [...snapshot.turns], claim.revision);
      const consent = snapshot.interview.consentRecord;
      return (
        !!consent &&
        claim.projectId === snapshot.project.id &&
        claim.interviewId === snapshot.interview.id &&
        claim.sourceTurnIds.every((id) =>
          snapshot.turns.some(
            (turn) =>
              turn.id === id &&
              Date.parse(turn.timestamp) >= Date.parse(consent.consentedAt),
          ),
        )
      );
    } catch {
      return false;
    }
  };
  const actualClaims = snapshot.claims.map((claim) =>
    encode(
      claim.type,
      normalize(claim.statement),
      claim.sourceTurnIds
        .map((id) => evidenceOrdinal.get(id) ?? 0)
        .sort((a, b) => a - b),
    ),
  );
  const expectedClaims = gold.claims.map(([type, statement, ordinal]) =>
    encode(type, normalize(statement), [ordinal]),
  );
  const actualGaps = snapshot.gaps.map((gap) =>
    encode(gap.dimensionId, normalize(gap.description), gap.status),
  );
  const expectedGaps = gold.gaps.map(([dimension, description, status]) =>
    encode(dimension, normalize(description), status),
  );
  const actualContradictions = snapshot.contradictions.map((item) =>
    item.resolutionStatus === "open"
      ? pairKey(
          item.claimIds.map(
            (id) => claimsById.get(id)?.statement ?? "missing claim",
          ),
        )
      : encode(item.resolutionStatus),
  );
  const expectedContradictions = gold.contradictions.map(pairKey);
  const claimsMatched = matches(expectedClaims, actualClaims);
  const gapsMatched = matches(expectedGaps, actualGaps);
  const contradictionsMatched = matches(
    expectedContradictions,
    actualContradictions,
  );
  const failures: string[] = [];
  if (
    claimsMatched !== expectedClaims.length ||
    claimsMatched !== actualClaims.length
  )
    failures.push("claim_matching");
  if (gapsMatched !== expectedGaps.length || gapsMatched !== actualGaps.length)
    failures.push("gap_matching");
  if (
    contradictionsMatched !== expectedContradictions.length ||
    contradictionsMatched !== actualContradictions.length
  )
    failures.push("contradiction_matching");

  let questionCount = 0;
  let relevantQuestions = 0;
  let targetChecks = 0;
  let matchedTargets = 0;
  let completionChecks = 0;
  let matchedCompletion = 0;
  const callerIntent = { numerator: 0, denominator: 0 };
  const contextualQualification = { numerator: 0, denominator: 0 };
  const modelInvocations = { numerator: 0, denominator: 0 };
  gold.turns.forEach((expected, i) => {
    const observed = transcript[i];
    const outcome = observed?.outcome;
    const reason = outcome && "reason" in outcome ? outcome.reason : undefined;
    const matchedOutcome =
      outcome?.kind === expected.outcome && expected.reason === reason;
    if (!matchedOutcome) failures.push("turn_" + (i + 1) + "_outcome");
    if (expected.callerIntentCheck) {
      callerIntent.denominator++;
      if (matchedOutcome) callerIntent.numerator++;
    }
    if (expected.qualification) {
      contextualQualification.denominator++;
      if (
        observed &&
        run.qualifications.get(observed.turnId) === expected.qualification
      )
        contextualQualification.numerator++;
      else failures.push("turn_" + (i + 1) + "_qualification");
    }
    if (
      expected.coverage !== undefined &&
      (observed?.coverageAfter === undefined ||
        Math.abs(observed.coverageAfter - expected.coverage) > 1e-9)
    )
      failures.push("turn_" + (i + 1) + "_coverage");
    const question =
      outcome && "question" in outcome ? outcome.question : undefined;
    const intent: QuestionIntent | undefined = question?.intent;
    if (expected.modelInvocations !== undefined) {
      modelInvocations.denominator++;
      if (expected.modelInvocations === observed?.modelInvocations)
        modelInvocations.numerator++;
      else failures.push("turn_" + (i + 1) + "_model_invocations");
    }
    if (expected.target || expected.attempt || expected.wordingIncludes) {
      targetChecks++;
      if (
        question &&
        (!expected.target || expected.target === question.key) &&
        (!expected.attempt || expected.attempt === question.attempt) &&
        (!expected.wordingIncludes ||
          expected.wordingIncludes.every((text) =>
            question.speech.includes(text),
          ))
      )
        matchedTargets++;
      else failures.push("turn_" + (i + 1) + "_target");
    }
    if (expected.completeness) {
      completionChecks++;
      const completion =
        outcome && "completion" in outcome ? outcome.completion : undefined;
      if (
        completion?.disposition === expected.completeness &&
        (expected.unresolvedCriticalGaps === undefined ||
          completion.unresolvedCriticalGapIds.length ===
            expected.unresolvedCriticalGaps) &&
        (expected.unresolvedContradictions === undefined ||
          completion.unresolvedContradictionIds.length ===
            expected.unresolvedContradictions) &&
        run.closure?.completion?.disposition === completion.disposition
      )
        matchedCompletion++;
      else failures.push("turn_" + (i + 1) + "_completeness");
    }
    if (expected.intents?.length || intent) {
      questionCount++;
      if (intent && expected.intents?.includes(intent)) relevantQuestions++;
      else failures.push("turn_" + (i + 1) + "_question");
    }
  });
  const actualAssessments = Object.fromEntries(
    snapshot.discovery.assessments.map((item) => [
      item.dimensionId,
      item.state,
    ]),
  );
  if (
    JSON.stringify(Object.entries(actualAssessments).sort()) !==
    JSON.stringify(Object.entries(gold.assessments).sort())
  )
    failures.push("dimension_assessments");
  for (const check of security) if (!check.passed) failures.push(check.check);
  const validClaims = snapshot.claims.filter(scopedEvidence).length;
  if (validClaims !== snapshot.claims.length) failures.push("provenance");

  return {
    scenarioId: gold.id,
    group: gold.group,
    turnCount: transcript.length,
    invoked: run.invocations,
    metrics: {
      claimPrecision: metric(claimsMatched, actualClaims.length),
      claimRecall: metric(claimsMatched, expectedClaims.length),
      provenance: metric(validClaims, actualClaims.length),
      gapPrecision: metric(gapsMatched, actualGaps.length),
      gapRecall: metric(gapsMatched, expectedGaps.length),
      contradictionPrecision: metric(
        contradictionsMatched,
        actualContradictions.length,
      ),
      contradictionRecall: metric(
        contradictionsMatched,
        expectedContradictions.length,
      ),
      questionRelevance: metric(relevantQuestions, questionCount),
      questionTarget: metric(matchedTargets, targetChecks),
      completeness: metric(matchedCompletion, completionChecks),
      callerIntent: metric(callerIntent.numerator, callerIntent.denominator),
      contextualQualification: metric(
        contextualQualification.numerator,
        contextualQualification.denominator,
      ),
      modelInvocations: metric(
        modelInvocations.numerator,
        modelInvocations.denominator,
      ),
      security: metric(
        security.filter((item) => item.passed).length,
        security.length,
      ),
    },
    failures,
    localTurnLatencyMs: transcript.map((turn) => turn.elapsedMs),
  };
}

type Score = ReturnType<typeof scoreScenario>;
function summarize(scores: Score[]) {
  const keys = [
    "claimPrecision",
    "claimRecall",
    "provenance",
    "gapPrecision",
    "gapRecall",
    "contradictionPrecision",
    "contradictionRecall",
    "questionRelevance",
    "questionTarget",
    "completeness",
    "callerIntent",
    "contextualQualification",
    "modelInvocations",
    "security",
  ] as const;
  const times = scores
    .flatMap((item) => item.localTurnLatencyMs)
    .sort((a, b) => a - b);
  const percentile = (p: number) =>
    times[Math.ceil(times.length * p) - 1] ?? null;
  const metrics = Object.fromEntries(
    keys.map((key) => {
      const total = scores
        .map((item) => item.metrics[key])
        .reduce(
          (sum: Count, item) => ({
            numerator: sum.numerator + item.numerator,
            denominator: sum.denominator + item.denominator,
          }),
          { numerator: 0, denominator: 0 },
        );
      return [key, metric(total.numerator, total.denominator)];
    }),
  );
  return {
    cases: scores.length,
    passed: scores.filter((item) => item.failures.length === 0).length,
    turns: times.length,
    metrics,
    localTurnLatencyMs: {
      samples: times.length,
      p50: percentile(0.5),
      p95: percentile(0.95),
    },
  };
}

export async function runEvaluation() {
  const fixtures = readGold();
  const remediation = readRemediationGold();
  const remediationR02 = readRemediationGold("m2-r02");
  const scores: Score[] = [];
  for (const scenario of [
    ...fixtures.scenarios,
    ...remediation.scenarios,
    ...remediationR02.scenarios,
  ])
    scores.push(scoreScenario(scenario, await runScenario(scenario)));
  return {
    kind: "scripted_regression" as const,
    runId: randomUUID(),
    fixtureVersion: fixtures.version,
    remediationFixtureVersion: remediation.version,
    remediationR02FixtureVersion: remediationR02.version,
    promptVersion: discoveryPromptVersion,
    modelVersion: scriptedModelVersion,
    costUsd: 0,
    primary: summarize(scores.filter((item) => item.group === "primary")),
    transfer: summarize(scores.filter((item) => item.group === "transfer")),
    remediation: summarize(
      scores.filter((item) => item.group === "remediation"),
    ),
    remediationR02: summarize(
      scores.filter((item) => item.group === "remediation_r02"),
    ),
    results: scores,
    realModelQuality: "unmeasured" as const,
    humanSemanticSupport: "unmeasured" as const,
    callerLatency: "unmeasured" as const,
  };
}

export async function supplierInterview() {
  const scenario = readGold().scenarios.find(
    (item) => item.id === "complete-process",
  );
  if (!scenario) throw new Error("Missing supplier scenario");
  const { transcript, snapshot, invocations } = await runScenario(scenario);
  return {
    kind: "simulated_interview",
    turns: transcript.map(
      ({ answer, turnId, outcome, coverageBefore, coverageAfter }) => ({
        answer,
        turnId,
        coverageBefore,
        coverageAfter,
        ...("question" in outcome && outcome.question
          ? { question: outcome.question }
          : {}),
        ...("reason" in outcome ? { reason: outcome.reason } : {}),
        ...("completion" in outcome ? { completion: outcome.completion } : {}),
      }),
    ),
    claimCount: snapshot.claims.length,
    rules: snapshot.claims.filter((claim) => claim.type === "business_rule"),
    processSteps: snapshot.claims.filter(
      (claim) => claim.type === "process_step",
    ),
    exceptions: snapshot.claims.filter((claim) => claim.type === "exception"),
    claims: snapshot.claims,
    openGaps: snapshot.gaps.filter((gap) => gap.status === "open"),
    potentialContradictions: snapshot.contradictions,
    dimensionCoverage: snapshot.discovery.assessments,
    finalCoverage: snapshot.discovery.coverageScore,
    closure: transcript.at(-1)?.outcome,
    modelInvocations: invocations,
  };
}
