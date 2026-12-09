import { randomUUID } from "node:crypto";
import { createDiscoveryModelDeadline } from "./model-deadline.js";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import {
  analyzeTurnResultSchema,
  type AnalyzeTurnResult,
  type OpenAiResponseAccounting,
  type TurnChanges,
} from "@handovr/contracts";
import {
  buildAnalysisContext,
  discoveryPromptVersion,
  precedingQuestionForTurn,
  type AnalysisContext,
} from "./analysis-context.js";
import {
  applyCallerIntentProposal,
  assessCallerIntent,
  callerClosingSpeech,
} from "./caller-intent.js";
import {
  qualifiesPendingEntity,
  qualifyAnswer,
} from "./answer-qualification.js";
import { DiscoveryDomainError } from "./coverage.js";
import { EvidencePolicyError } from "./evidence.js";
import {
  assessCompletion,
  recoveryQuestion,
  selectQuestion,
  stopClarification,
  unknownAnswer,
} from "./question-policy.js";
import {
  discoveryTurnRequestSchema,
  discoveryAbort,
  type DiscoveryDiagnostic,
  type DiscoveryModelObservation,
  type DiscoveryModelStage,
  minimumCallerControlMs,
  type DiscoveryAnalysisModel,
  type DiscoveryModelAccounting,
  type DiscoveryControl,
  type DiscoveryExecutor,
  type DiscoveryFailure,
  type DiscoveryOutcome,
  type DiscoveryRepositoryPort,
  type DiscoveryTurnRequest,
  type DiscoveryUsage,
} from "./runtime-types.js";
import {
  prepareValidatedTurnChanges,
  validateAuthoritativeTurnContext,
  type AuthoritativeTurnContext,
  type TurnPreparationDependencies,
  type ValidatedTurnApplication,
} from "./turn-application.js";

type Execution = {
  request: DiscoveryTurnRequest;
  control: DiscoveryControl;
  traceId: string;
  modelInvocations: number;
  committed?: TurnChanges;
};

type Observation = {
  event: string;
  elapsedMs?: number;
  diagnostic?: DiscoveryDiagnostic;
  lastModelStage?: DiscoveryModelStage;
  httpStatus?: number;
  usageKnown?: boolean;
  failure?: DiscoveryFailure | undefined;
  outcome?: string;
  reason?: string | undefined;
  intent?: string | undefined;
  invocationCount?: number;
  attempt?: number;
  targetCategory?: string;
  disposition?: string;
  unresolvedCriticalGaps?: number;
  unresolvedContradictions?: number;
  exhaustedObjectives?: number;
  qualification?: string;
  omittedItems?: number | undefined;
  claims?: number;
  gaps?: number;
  contradictions?: number;
  coverageBefore?: number | undefined;
  coverageAfter?: number | undefined;
} & Partial<DiscoveryUsage & OpenAiResponseAccounting>;

export type DiscoveryObservation = Observation & {
  traceId: string;
  projectId: string;
  interviewId: string;
  turnId: string;
  promptVersion: string;
  modelId: string;
  modelProfileId?: string;
};

const graphState = Annotation.Root({
  execution: Annotation<Execution>(),
  context: Annotation<AuthoritativeTurnContext>(),
  liveUntil: Annotation<number>(),
  analysis: Annotation<AnalysisContext>(),
  proposal: Annotation<AnalyzeTurnResult>(),
  command: Annotation<ValidatedTurnApplication>(),
  committed: Annotation<TurnChanges>(),
  failure: Annotation<DiscoveryFailure>(),
  clarifyAnswer: Annotation<boolean>(),
  outcome: Annotation<DiscoveryOutcome>(),
});
type State = typeof graphState.State;
type StateUpdate = Partial<State>;

export interface DiscoveryExecutorOptions {
  repository: DiscoveryRepositoryPort;
  model: DiscoveryAnalysisModel;
  modelTimeoutMs?: number;
  maxConsecutiveFailures?: number;
  now?: () => number;
  generateId?: TurnPreparationDependencies["generateId"];
  observe?: (event: DiscoveryObservation) => void;
}

const closeSpeech = "Thank you. I have enough information for this interview.";

function authorityFailure(
  context: AuthoritativeTurnContext,
  input: DiscoveryTurnRequest,
): DiscoveryFailure | undefined {
  const { project, interview } = context;
  if (
    project.id !== input.projectId ||
    interview.projectId !== input.projectId ||
    interview.id !== input.interviewId ||
    context.currentTurnId !== input.turnId ||
    context.idempotencyKey !== input.idempotencyKey
  )
    return "scope_conflict";
  if (interview.consentStatus === "withdrawn") return "consent_withdrawn";
  if (interview.consentStatus !== "granted") return "consent_required";
  if (interview.status !== "active") return "lifecycle_closed";
  if (interview.providerCall?.sessionId !== input.sessionId)
    return "authority_lost";
  if (interview.revision !== input.expectedInterviewRevision)
    return "revision_conflict";
}

function resultFailure(code: string): DiscoveryFailure {
  switch (code) {
    case "scope_mismatch":
      return "scope_conflict";
    case "revision_conflict":
    case "duplicate":
      return "revision_conflict";
    case "consent_required":
      return "consent_required";
    case "consent_withdrawn":
      return "consent_withdrawn";
    case "invalid_state":
      return "lifecycle_closed";
    case "commit_unconfirmed":
      return "commit_unconfirmed";
    case "not_found":
    case "lease_lost":
      return "authority_lost";
    default:
      return "persistence_failure";
  }
}

function proposalFailure(
  proposal: AnalyzeTurnResult,
  analysis: AnalysisContext,
): DiscoveryFailure | undefined {
  const { currentTurn, claims, gaps, recentTurns } = analysis.data;
  const visibleTurns = new Set([
    currentTurn.id,
    ...recentTurns.map((turn) => turn.id),
  ]);
  if (
    proposal.newClaims.some(
      (claim) =>
        !claim.sourceTurnIds.includes(currentTurn.id) ||
        claim.sourceTurnIds.some((id) => !visibleTurns.has(id)),
    ) ||
    proposal.coverageUpdates.some(
      (update) =>
        update.evidenceTurnIds.some((id) => !visibleTurns.has(id)) ||
        (update.state !== "unexplored" &&
          !update.evidenceTurnIds.includes(currentTurn.id)),
    )
  )
    return "invalid_evidence";

  const claimRefs = new Set([
    ...claims.map((claim) => claim.id),
    ...proposal.newClaims.map((claim) => claim.proposalRef),
  ]);
  const gapIds = new Set(gaps.map((gap) => gap.id));
  if (
    [
      ...proposal.confirmedClaimIds,
      ...proposal.newGaps.flatMap((gap) => gap.relatedClaimRefs),
      ...proposal.potentialContradictions.flatMap((item) => item.claimRefs),
      ...proposal.resolvedGaps.flatMap((gap) => gap.supportingClaimRefs),
    ].some((ref) => !claimRefs.has(ref)) ||
    proposal.resolvedGaps.some(
      (gap) =>
        !gapIds.has(gap.gapId) ||
        new Set(gap.supportingClaimRefs).size !==
          gap.supportingClaimRefs.length,
    )
  )
    return "invalid_claim_reference";

  // Live resolution needs definite support from this answer. The shared domain
  // command also serves existing callers that validate earlier evidence.
  if (proposal.resolvedGaps.length) {
    const supported = new Set([
      ...claims
        .filter(
          (claim) =>
            !claim.uncertainty && claim.sourceTurnIds.includes(currentTurn.id),
        )
        .map((claim) => claim.id),
      ...proposal.newClaims
        .filter((claim) => !claim.uncertainty)
        .map((claim) => claim.proposalRef),
    ]);
    if (
      proposal.resolvedGaps.some(
        (gap) => !gap.supportingClaimRefs.some((ref) => supported.has(ref)),
      )
    )
      return "invalid_evidence";
  }
  if (
    unknownAnswer(currentTurn.text) &&
    (proposal.newClaims.length ||
      proposal.confirmedClaimIds.length ||
      proposal.resolvedGaps.length ||
      proposal.coverageUpdates.length ||
      proposal.potentialContradictions.length)
  )
    return "invalid_evidence";
}

async function invokeModel(
  model: DiscoveryAnalysisModel,
  analysis: AnalysisContext,
  signal: AbortSignal,
  timeoutMs: number,
  deadlineReason:
    | typeof discoveryAbort.model_deadline
    | typeof discoveryAbort.runtime_deadline,
  started: number,
  beforeEntry: (() => void) | undefined,
  onEntry: () => void,
  observe: (event: Observation) => void,
): ReturnType<DiscoveryAnalysisModel["analyzeTurn"]> {
  const deadline = createDiscoveryModelDeadline(
    signal,
    timeoutMs,
    deadlineReason,
    started,
  );
  const combined = deadline.signal;
  let lastStage: DiscoveryModelStage | undefined;
  let observing = true;
  let entered = false;
  const entryObservations: DiscoveryModelObservation[] = [];
  const report = (event: DiscoveryModelObservation) => {
    if (!observing || combined.aborted) return;
    if (event.event !== "model_diagnostic") lastStage = event.event;
    if (entered) observe(event);
    else entryObservations.push(event);
  };
  const cancelled = (receipt?: DiscoveryModelAccounting) => {
    const reason = (
      Object.keys(discoveryAbort) as Array<keyof typeof discoveryAbort>
    ).find((key) => discoveryAbort[key] === combined.reason);
    const diagnostic =
      reason === "model_deadline" &&
      (lastStage === "http_headers" || lastStage === "http_body_started")
        ? "body_deadline"
        : (reason ?? "external_cancellation");
    observe({
      event: "model_aborted",
      diagnostic,
      invocationCount: entered ? 1 : 0,
      ...(lastStage && { lastModelStage: lastStage }),
      elapsedMs: performance.now() - started,
    });
    return {
      ok: false as const,
      category: deadline.timedOut()
        ? ("timeout" as const)
        : ("cancelled" as const),
      usage: receipt?.usage,
      accounting: receipt?.accounting,
    };
  };
  try {
    if (!deadline.isActive()) return cancelled();
    const request = structuredClone(analysis);
    if (!deadline.isActive()) return cancelled();
    beforeEntry?.();
    if (!deadline.isActive()) return cancelled();
    let pending: ReturnType<DiscoveryAnalysisModel["analyzeTurn"]>;
    try {
      pending = model.analyzeTurn(request, combined, report, deadline.isActive);
    } finally {
      // Record actual entry even if an injected adapter throws synchronously.
      // Buffer its immediate observations so no observer runs at the entry fence.
      entered = true;
      onEntry();
      entryObservations.forEach(observe);
    }
    const result = await Promise.race([pending, deadline.interrupted]);
    return !deadline.isActive() || !result ? cancelled(result) : result;
  } catch {
    return deadline.isActive()
      ? { ok: false, category: "provider_unavailable" }
      : cancelled();
  } finally {
    observing = false;
    deadline.close();
  }
}

const afterStage = (state: State) =>
  state.outcome ? "done" : state.failure ? "recover" : "next";
const failureOutcome = (reason: DiscoveryFailure): StateUpdate => ({
  outcome: { kind: "failure", reason },
});

export function createDiscoveryExecutor(
  options: DiscoveryExecutorOptions,
): DiscoveryExecutor {
  const { model, repository } = options;
  const now = options.now ?? Date.now;
  const modelTimeoutMs = options.modelTimeoutMs ?? 3000;
  const maxConsecutiveFailures = options.maxConsecutiveFailures ?? 2;
  if (
    !Number.isInteger(modelTimeoutMs) ||
    modelTimeoutMs < 1 ||
    modelTimeoutMs > 30000 ||
    !Number.isInteger(maxConsecutiveFailures) ||
    maxConsecutiveFailures < 1 ||
    maxConsecutiveFailures > 5
  )
    throw new RangeError("Invalid discovery execution budget");

  const observe = ({ request, traceId }: Execution, event: Observation) => {
    try {
      options.observe?.({
        ...event,
        traceId,
        projectId: request.projectId,
        interviewId: request.interviewId,
        turnId: request.turnId,
        promptVersion: discoveryPromptVersion,
        modelId: model.modelId,
        ...(model.modelProfileId && { modelProfileId: model.modelProfileId }),
      });
    } catch {
      // An observation callback cannot affect authority or the commit result.
    }
  };

  const stopped = ({
    execution,
    liveUntil,
    committed,
    context,
  }: State): DiscoveryOutcome | undefined => {
    if (execution.control.signal.aborted)
      return { kind: "cancelled", ...(committed && { committed }) };
    if (liveUntil !== undefined && now() >= liveUntil)
      return {
        kind: "close",
        reason: "duration_expired",
        ...(context && { completion: assessCompletion(context, committed) }),
        ...(committed && { committed }),
      };
  };

  const callerControl = (
    context: AuthoritativeTurnContext,
    liveUntil: number,
    control: DiscoveryControl,
    direction: Exclude<ReturnType<typeof assessCallerIntent>, "continue">,
  ): DiscoveryOutcome => {
    if (direction === "stop")
      return {
        kind: "close",
        reason: "caller_stop",
        speech: callerClosingSpeech,
        completion: assessCompletion(context),
      };
    const enoughTime =
      liveUntil - now() >= minimumCallerControlMs &&
      control.controlWindowAvailable?.() !== false;
    if (!enoughTime)
      return {
        kind: "close",
        reason: "duration_expired",
        completion: assessCompletion(context),
      };
    if (direction === "unresolved")
      return {
        kind: "close",
        reason: "caller_intent_unclear",
        speech: "Thank you for your time. We can leave it here for today.",
        completion: assessCompletion(context),
      };
    if (direction === "resume")
      return {
        kind: "resume_discovery",
        question: {
          key: "resume:" + context.currentTurnId,
          intent: "explore_dimension",
          speech: "Could you continue describing the process?",
          sourceTurnId: context.currentTurnId,
        },
      };
    return {
      kind: "clarify_intent",
      question: stopClarification(context.currentTurnId),
    };
  };

  const inFlight = new Set<string>();
  const graph = new StateGraph(graphState)
    .addNode("load_authority", async (state): Promise<StateUpdate> => {
      const { execution } = state;
      const { request, control } = execution;
      const early = stopped(state);
      if (early) return { outcome: early };
      const loadedAt = performance.now();
      const loaded = await repository.loadTurn(request, control.signal);
      observe(execution, {
        event: "authority_loaded",
        elapsedMs: performance.now() - loadedAt,
      });
      if (control.signal.aborted) return { outcome: { kind: "cancelled" } };
      if (!loaded.ok) return failureOutcome(resultFailure(loaded.code));
      const { liveUntil, previousCommit } = loaded.value;
      const invalid = authorityFailure(loaded.value.context, request);
      if (invalid) return failureOutcome(invalid);
      let context: AuthoritativeTurnContext;
      try {
        context = validateAuthoritativeTurnContext(loaded.value.context);
      } catch (error) {
        return failureOutcome(
          error instanceof DiscoveryDomainError &&
            error.code === "INVALID_SCOPE"
            ? "scope_conflict"
            : "invalid_evidence",
        );
      }
      if (previousCommit)
        return { outcome: { kind: "replay", committed: previousCommit } };
      const turn = context.turns.find((item) => item.id === request.turnId)!;
      const intent = assessCallerIntent(
        turn.text,
        precedingQuestionForTurn(context, turn, control.precedingQuestion),
      );
      if (intent !== "continue") {
        const outcome = callerControl(context, liveUntil, control, intent);
        observe(execution, {
          event: "caller_control",
          intent,
          outcome: outcome.kind,
        });
        return { context, liveUntil, outcome };
      }
      if (now() >= liveUntil || control.modelWindowAvailable?.() === false)
        return {
          outcome: {
            kind: "close",
            reason: "duration_expired",
            completion: assessCompletion(context),
          },
        };
      if ((control.requestsRemaining ?? 1) <= 0)
        return {
          outcome: {
            kind: "close",
            reason: "request_budget",
            completion: assessCompletion(context),
          },
        };
      return { context, liveUntil };
    })
    .addNode("build_context", (state): StateUpdate => {
      const outcome = stopped(state);
      if (outcome) return { outcome };
      const start = performance.now();
      const analysis = buildAnalysisContext(
        state.context,
        now(),
        state.liveUntil,
        state.execution.control.questionHistory ?? [],
        state.execution.control,
      );
      observe(state.execution, {
        event: "context_built",
        elapsedMs: performance.now() - start,
        omittedItems: analysis?.omitted,
      });
      return analysis ? { analysis } : { failure: "context_budget" };
    })
    .addNode("analyze", async (state): Promise<StateUpdate> => {
      const outcome = stopped(state);
      if (outcome) return { outcome };
      const { execution, analysis, liveUntil } = state;
      const admissionStarted = performance.now();
      const admitted = execution.control.beforeModel
        ? await execution.control.beforeModel()
        : undefined;
      const start = performance.now();
      const remaining = Math.max(0, liveUntil - now());
      if (admitted !== undefined) {
        observe(execution, {
          event: "invocation_admission",
          elapsedMs: start - admissionStarted,
          outcome: admitted ? "completed" : "failed",
        });
        if (!admitted) return failureOutcome("persistence_failure");
      }
      const afterReservation = stopped(state);
      if (afterReservation) return { outcome: afterReservation };
      const result = await invokeModel(
        model,
        analysis,
        execution.control.signal,
        Math.min(modelTimeoutMs, remaining),
        remaining <= modelTimeoutMs
          ? discoveryAbort.runtime_deadline
          : discoveryAbort.model_deadline,
        start,
        execution.control.onModelRequested,
        () => {
          execution.modelInvocations++;
          observe(execution, { event: "model_requested", invocationCount: 1 });
        },
        (event) => observe(execution, event),
      );
      observe(execution, {
        event: "model_responded",
        elapsedMs: performance.now() - start,
        outcome: result.ok ? "ok" : result.category,
        invocationCount: execution.modelInvocations,
        usageKnown: result.usage !== undefined,
        ...result.accounting,
        ...(result.usage
          ? {
              inputTokens: result.usage.inputTokens,
              outputTokens: result.usage.outputTokens,
              ...(result.usage.cachedInputTokens === undefined
                ? {}
                : { cachedInputTokens: result.usage.cachedInputTokens }),
              ...(result.usage.reasoningTokens === undefined
                ? {}
                : { reasoningTokens: result.usage.reasoningTokens }),
              ...(result.usage.estimatedMicroUsd === undefined
                ? {}
                : {
                    estimatedMicroUsd: result.usage.estimatedMicroUsd,
                  }),
            }
          : {}),
      });
      if (execution.control.signal.aborted)
        return { outcome: { kind: "cancelled" } };
      const parsedAt = performance.now();
      const parsed = result.ok
        ? analyzeTurnResultSchema.safeParse(result.value)
        : undefined;
      const { currentTurn } = analysis.data;
      const assisted = applyCallerIntentProposal(
        currentTurn,
        parsed?.data?.callerIntent,
      );
      if (assisted) {
        const latest = await repository.loadTurn(
          execution.request,
          execution.control.signal,
        );
        if (execution.control.signal.aborted)
          return { outcome: { kind: "cancelled" } };
        if (!latest.ok) return failureOutcome(resultFailure(latest.code));
        const invalid = authorityFailure(
          latest.value.context,
          execution.request,
        );
        if (invalid) return failureOutcome(invalid);
        if (latest.value.previousCommit)
          return {
            outcome: { kind: "replay", committed: latest.value.previousCommit },
          };
        const outcome = callerControl(
          latest.value.context,
          latest.value.liveUntil,
          execution.control,
          "clarify",
        );
        observe(execution, {
          event: "caller_control",
          intent: "model_assisted",
          outcome: outcome.kind,
        });
        return { outcome };
      }
      const after = stopped(state);
      if (after) return { outcome: after };
      if (!result.ok)
        return {
          failure:
            result.category === "cancelled"
              ? "provider_unavailable"
              : result.category,
        };
      const qualification = qualifyAnswer(currentTurn);
      const clarifyAnswer =
        qualification === "uncertain" ||
        (qualification === "pending_fragment" &&
          !(
            parsed?.success && qualifiesPendingEntity(currentTurn, parsed.data)
          ));
      const failure = parsed?.success
        ? proposalFailure(parsed.data, analysis)
        : "invalid_output";
      observe(execution, {
        event: "proposal_checked",
        elapsedMs: performance.now() - parsedAt,
        failure,
        qualification,
      });
      if (!parsed?.success || failure)
        return { failure: failure ?? "invalid_output" };
      if (clarifyAnswer)
        return {
          clarifyAnswer,
          proposal: {
            ...parsed.data,
            newClaims: [],
            confirmedClaimIds: [],
            potentialContradictions: [],
            newGaps: [],
            resolvedGaps: [],
            coverageUpdates: [],
            proposedNextAction: "request_clarification",
          },
        };
      return { proposal: parsed.data };
    })
    .addNode("prepare_application", (state): StateUpdate => {
      const outcome = stopped(state);
      if (outcome) return { outcome };
      const start = performance.now();
      try {
        const command = prepareValidatedTurnChanges(
          state.proposal,
          state.context,
          {
            now: () => new Date(now()).toISOString(),
            generateId:
              options.generateId ?? ((prefix) => prefix + ":" + randomUUID()),
          },
        );
        observe(state.execution, {
          event: "application_issued",
          elapsedMs: performance.now() - start,
        });
        return { command };
      } catch (error) {
        const failure =
          error instanceof EvidencePolicyError
            ? "invalid_evidence"
            : error instanceof DiscoveryDomainError &&
                error.code === "INVALID_CLAIM_REFERENCE"
              ? "invalid_claim_reference"
              : "invalid_output";
        observe(state.execution, {
          event: "application_rejected",
          failure,
          elapsedMs: performance.now() - start,
        });
        return { failure };
      }
    })
    .addNode("apply", async (state): Promise<StateUpdate> => {
      const outcome = stopped(state);
      if (outcome) return { outcome };
      const { request, control } = state.execution;
      const start = performance.now();
      // This wait is intentional. An adapter must report the real commit outcome even
      // when cancellation becomes observable during a transaction's commit.
      const applied = await repository
        .applyTurnChanges(state.command, request, control.signal)
        .catch(() => ({
          ok: false as const,
          code: "commit_unconfirmed" as const,
        }));
      observe(state.execution, {
        event: applied.ok ? "application_committed" : "application_rejected",
        elapsedMs: performance.now() - start,
        ...(applied.ok
          ? {
              claims: applied.value.claims.length,
              gaps: applied.value.gaps.length,
              contradictions: applied.value.contradictions.length,
              coverageBefore: state.context.discovery.coverageScore,
              coverageAfter: applied.value.discovery.coverageScore,
            }
          : { failure: resultFailure(applied.code) }),
      });
      if (!applied.ok) {
        if (applied.code === "commit_unconfirmed")
          return failureOutcome("commit_unconfirmed");
        const after = stopped(state);
        if (after) return { outcome: after };
        if (
          ["consent_required", "invalid_state", "lease_lost"].includes(
            applied.code,
          )
        ) {
          const latest = await repository.loadTurn(request, control.signal);
          const check = stopped(state);
          if (check) return { outcome: check };
          const invalid = latest.ok
            ? authorityFailure(latest.value.context, request)
            : resultFailure(latest.code);
          if (invalid) return failureOutcome(invalid);
        }
        return failureOutcome(resultFailure(applied.code));
      }
      state.execution.committed = applied.value;
      return { committed: applied.value };
    })
    .addNode("select_action", (state): StateUpdate => {
      const { context, committed, proposal, execution } = state;
      const outcome = stopped(state);
      if (outcome) return { outcome };
      const start = performance.now();
      const { question, exhaustedObjectiveKeys } = selectQuestion(
        context,
        committed,
        proposal,
        execution.control,
        state.clarifyAnswer === true,
      );
      const completion = assessCompletion(
        context,
        committed,
        exhaustedObjectiveKeys,
      );
      const canComplete = completion.disposition === "sufficient";
      if (canComplete && (!question || question.intent === "explore_dimension"))
        return {
          outcome: {
            kind: "close",
            reason: "coverage_target",
            speech: closeSpeech,
            completion,
            committed,
          },
        };
      observe(execution, {
        event: "question_selected",
        elapsedMs: performance.now() - start,
        intent: question?.intent,
        ...(question && {
          attempt: question.attempt ?? 1,
          targetCategory: question.key.split(":")[0],
        }),
      });
      return {
        outcome: question
          ? { kind: "continue", question, committed }
          : {
              kind: "close",
              reason: "questions_exhausted",
              speech:
                "Thank you for your time. Some details still need clarification.",
              completion,
              committed,
            },
      };
    })
    .addNode("recover", async (state): Promise<StateUpdate> => {
      const outcome = stopped(state);
      if (outcome) return { outcome };
      const { request, control } = state.execution;
      const latest = await repository.loadTurn(request, control.signal);
      const after = stopped(state);
      if (after) return { outcome: after };
      if (!latest.ok) return failureOutcome(resultFailure(latest.code));
      const invalid = authorityFailure(latest.value.context, request);
      if (invalid) return failureOutcome(invalid);
      if (now() >= latest.value.liveUntil)
        return {
          outcome: {
            kind: "close",
            reason: "duration_expired",
            completion: assessCompletion(latest.value.context),
          },
        };
      if (latest.value.previousCommit)
        return {
          outcome: { kind: "replay", committed: latest.value.previousCommit },
        };
      const question = recoveryQuestion(control.questionHistory ?? []);
      if (
        !question ||
        (control.consecutiveFailures ?? 0) + 1 >= maxConsecutiveFailures
      )
        return {
          outcome: {
            kind: "failure",
            reason: state.failure,
            close: "failure_budget",
            completion: assessCompletion(latest.value.context),
          },
        };
      return { outcome: { kind: "failure", reason: state.failure, question } };
    })
    .addEdge(START, "load_authority")
    .addConditionalEdges("load_authority", afterStage, {
      done: END,
      recover: "recover",
      next: "build_context",
    })
    .addConditionalEdges("build_context", afterStage, {
      done: END,
      recover: "recover",
      next: "analyze",
    })
    .addConditionalEdges("analyze", afterStage, {
      done: END,
      recover: "recover",
      next: "prepare_application",
    })
    .addConditionalEdges("prepare_application", afterStage, {
      done: END,
      recover: "recover",
      next: "apply",
    })
    .addConditionalEdges("apply", afterStage, {
      done: END,
      recover: "recover",
      next: "select_action",
    })
    .addEdge("select_action", END)
    .addEdge("recover", END)
    .compile();

  return async (input, control) => {
    const request = discoveryTurnRequestSchema.safeParse(input);
    if (!request.success) return { kind: "failure", reason: "scope_conflict" };
    const execution: Execution = {
      request: request.data,
      control,
      traceId: control.traceId ?? randomUUID(),
      modelInvocations: 0,
    };
    if (
      [
        "LANGSMITH_TRACING",
        "LANGSMITH_TRACING_V2",
        "LANGCHAIN_TRACING",
        "LANGCHAIN_TRACING_V2",
        "LANGCHAIN_VERBOSE",
      ].some((key) => process.env[key] === "true")
    )
      return { kind: "failure", reason: "configuration_error" };
    if (control.signal.aborted) return { kind: "cancelled" };
    const key = JSON.stringify([
      request.data.projectId,
      request.data.interviewId,
      request.data.turnId,
    ]);
    if (inFlight.has(key))
      return { kind: "failure", reason: "revision_conflict" };
    inFlight.add(key);
    const started = performance.now();
    observe(execution, { event: "turn_received" });
    let outcome: DiscoveryOutcome;
    try {
      // Do not race LangGraph itself against the caller signal. Nodes cooperate
      // with cancellation, and only the repository can attest to a commit.
      const result = await graph.invoke({ execution }, { recursionLimit: 10 });
      const callerStopped =
        result.outcome.kind === "close" &&
        result.outcome.reason === "caller_stop";
      const commitUnconfirmed =
        result.outcome.kind === "failure" &&
        result.outcome.reason === "commit_unconfirmed";
      outcome =
        commitUnconfirmed || (callerStopped && !control.signal.aborted)
          ? result.outcome
          : (stopped(result) ?? result.outcome);
    } catch {
      const commit = execution.committed
        ? { committed: execution.committed }
        : {};
      outcome = control.signal.aborted
        ? { kind: "cancelled", ...commit }
        : { kind: "failure", reason: "persistence_failure", ...commit };
    } finally {
      inFlight.delete(key);
    }
    if (
      outcome.kind === "close" ||
      (outcome.kind === "failure" && outcome.close)
    ) {
      const assessment = outcome.completion;
      observe(execution, {
        event: "closure_selected",
        reason: outcome.kind === "close" ? outcome.reason : outcome.close,
        disposition: assessment?.disposition ?? "not_assessed",
        coverageAfter: assessment?.coverageScore,
        ...(assessment && {
          unresolvedCriticalGaps: assessment.unresolvedCriticalGapIds.length,
          unresolvedContradictions:
            assessment.unresolvedContradictionIds.length,
          exhaustedObjectives: assessment.exhaustedObjectiveKeys.length,
        }),
      });
    }
    observe(execution, {
      event: "turn_finished",
      outcome: outcome.kind,
      invocationCount: execution.modelInvocations,
      reason: "reason" in outcome ? outcome.reason : undefined,
      elapsedMs: performance.now() - started,
    });
    return outcome;
  };
}
