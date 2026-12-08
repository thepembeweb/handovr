import { randomUUID } from "node:crypto";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import {
  analyzeTurnResultSchema,
  type AnalyzeTurnResult,
  type TurnChanges,
} from "@handovr/contracts";
import {
  buildAnalysisContext,
  discoveryPromptVersion,
  type AnalysisContext,
} from "./analysis-context.js";
import { DiscoveryDomainError } from "./coverage.js";
import { EvidencePolicyError } from "./evidence.js";
import {
  discoveryClosure,
  explicitStop,
  recoveryQuestion,
  selectQuestion,
  unknownAnswer,
} from "./question-policy.js";
import {
  discoveryTurnRequestSchema,
  type DiscoveryAnalysisModel,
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
  committed?: TurnChanges;
};

type Observation = {
  event: string;
  elapsedMs?: number;
  failure?: DiscoveryFailure | undefined;
  outcome?: string;
  reason?: string | undefined;
  intent?: string | undefined;
  invocationCount?: number;
  omittedItems?: number | undefined;
  claims?: number;
  gaps?: number;
  contradictions?: number;
  coverageBefore?: number | undefined;
  coverageAfter?: number | undefined;
} & Partial<DiscoveryUsage>;

export type DiscoveryObservation = Observation & {
  traceId: string;
  projectId: string;
  interviewId: string;
  turnId: string;
  promptVersion: string;
  modelId: string;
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
    case "invalid_state":
      return "lifecycle_closed";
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
): ReturnType<DiscoveryAnalysisModel["analyzeTurn"]> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = AbortSignal.any([signal, timeout]);
  const cancelled = () => ({
    ok: false as const,
    category: signal.aborted ? ("cancelled" as const) : ("timeout" as const),
  });
  if (combined.aborted) return cancelled();
  let abort: (() => void) | undefined;
  try {
    const expiration = new Promise<ReturnType<typeof cancelled>>((resolve) => {
      abort = () => resolve(cancelled());
      combined.addEventListener("abort", abort, { once: true });
    });
    const result = await Promise.race([
      model.analyzeTurn(structuredClone(analysis), combined),
      expiration,
    ]);
    return combined.aborted ? cancelled() : result;
  } catch {
    return combined.aborted
      ? cancelled()
      : { ok: false, category: "provider_unavailable" };
  } finally {
    if (abort) combined.removeEventListener("abort", abort);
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
      });
    } catch {
      // An observation callback cannot affect authority or the commit result.
    }
  };

  const stopped = ({
    execution,
    liveUntil,
    committed,
  }: State): DiscoveryOutcome | undefined => {
    if (execution.control.signal.aborted)
      return { kind: "cancelled", ...(committed && { committed }) };
    if (liveUntil !== undefined && now() >= liveUntil)
      return {
        kind: "close",
        reason: "duration_expired",
        ...(committed && { committed }),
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
      if (now() >= liveUntil)
        return { outcome: { kind: "close", reason: "duration_expired" } };
      const turn = context.turns.find((item) => item.id === request.turnId);
      if (turn && explicitStop(turn.text))
        return {
          outcome: {
            kind: "close",
            reason: "caller_stop",
            speech: "Understood. Thank you for your time.",
          },
        };
      if ((control.requestsRemaining ?? 1) <= 0)
        return { outcome: { kind: "close", reason: "request_budget" } };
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
      const start = performance.now();
      observe(execution, { event: "model_requested", invocationCount: 1 });
      const result = await invokeModel(
        model,
        analysis,
        execution.control.signal,
        Math.max(1, Math.min(modelTimeoutMs, Math.ceil(liveUntil - now()))),
      );
      observe(execution, {
        event: "model_responded",
        elapsedMs: performance.now() - start,
        outcome: result.ok ? "ok" : result.category,
        ...(result.usage
          ? {
              inputTokens: result.usage.inputTokens,
              outputTokens: result.usage.outputTokens,
              ...(result.usage.estimatedMicroUsd === undefined
                ? {}
                : {
                    estimatedMicroUsd: result.usage.estimatedMicroUsd,
                  }),
            }
          : {}),
      });
      const after = stopped(state);
      if (after) return { outcome: after };
      if (!result.ok)
        return result.category === "cancelled"
          ? { outcome: { kind: "cancelled" } }
          : { failure: result.category };
      const parsedAt = performance.now();
      const parsed = analyzeTurnResultSchema.safeParse(result.value);
      const failure = parsed.success
        ? proposalFailure(parsed.data, analysis)
        : "invalid_output";
      observe(execution, {
        event: "proposal_checked",
        elapsedMs: performance.now() - parsedAt,
        failure,
      });
      return parsed.success && !failure
        ? { proposal: parsed.data }
        : { failure: failure ?? "invalid_output" };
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
      const applied = await repository.applyTurnChanges(
        state.command,
        request,
        control.signal,
      );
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
      const question = selectQuestion(
        context,
        committed,
        proposal,
        execution.control.questionHistory ?? [],
      );
      const canComplete = discoveryClosure(context, committed);
      if (canComplete && (!question || question.intent === "explore_dimension"))
        return {
          outcome: {
            kind: "close",
            reason: "coverage_target",
            speech: closeSpeech,
            committed,
          },
        };
      observe(execution, {
        event: "question_selected",
        elapsedMs: performance.now() - start,
        intent: question?.intent,
      });
      return {
        outcome: question
          ? { kind: "continue", question, committed }
          : {
              kind: "close",
              reason: "questions_exhausted",
              speech: "Thank you. We’ll finish here for now.",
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
        return { outcome: { kind: "close", reason: "duration_expired" } };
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
    .addNode("record_closure", (state): StateUpdate => {
      if (state.outcome.kind === "close")
        observe(state.execution, {
          event: "closure_selected",
          reason: state.outcome.reason,
        });
      return {};
    })
    .addEdge("record_closure", END)
    .addConditionalEdges(
      "select_action",
      (state) => (state.outcome?.kind === "close" ? "close" : "end"),
      { close: "record_closure", end: END },
    )
    .addEdge("recover", END)
    .compile();

  return async (input, control) => {
    const request = discoveryTurnRequestSchema.safeParse(input);
    if (!request.success) return { kind: "failure", reason: "scope_conflict" };
    const execution: Execution = {
      request: request.data,
      control,
      traceId: randomUUID(),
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
      outcome = stopped(result) ?? result.outcome;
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
    observe(execution, {
      event: "turn_finished",
      outcome: outcome.kind,
      reason: "reason" in outcome ? outcome.reason : undefined,
      elapsedMs: performance.now() - started,
    });
    return outcome;
  };
}
