import type {
  AnalyzeTurnResult,
  DiscoveryCompletionAssessment,
  ConversationTurn,
  OpenAiResponseAccounting,
  TurnChanges,
} from "@handovr/contracts";
import {
  domainIdSchema,
  idempotencyKeySchema,
  revisionSchema,
} from "@handovr/contracts";
import { z } from "zod";
import type { AnalysisContext } from "./analysis-context.js";
import type { OperationResult, ProviderFailureCategory } from "./ports.js";
import type {
  AuthoritativeTurnContext,
  ValidatedTurnApplication,
} from "./turn-application.js";

export const discoveryTurnRequestSchema = z
  .object({
    projectId: domainIdSchema,
    interviewId: domainIdSchema,
    sessionId: z.string().min(1).max(128),
    turnId: domainIdSchema,
    idempotencyKey: idempotencyKeySchema,
    expectedInterviewRevision: revisionSchema,
    reservationToken: z.string().uuid().optional(),
  })
  .strict();

export type DiscoveryTurnRequest = z.infer<typeof discoveryTurnRequestSchema>;

// Reserve time for a fenced control response independently of model latency.
export const minimumCallerControlMs = 400;

export const discoveryModelStageSchema = z.enum([
  "adapter_entered",
  "http_submitted",
  "http_headers",
  "http_body_started",
  "http_body_completed",
  "response_parsed",
  "proposal_schema_checked",
]);

export const discoveryDiagnosticSchema = z.enum([
  "model_deadline",
  "body_deadline",
  "runtime_deadline",
  "caller_interruption",
  "consent_withdrawal",
  "session_termination",
  "runtime_shutdown",
  "external_cancellation",
  "transport_failure",
  "provider_rejection",
  "rate_limit",
  "invalid_envelope",
  "invalid_proposal",
]);

// Identity prevents arbitrary abort strings from becoming diagnostic metadata.
export const discoveryAbort = {
  model_deadline: Symbol("model_deadline"),
  runtime_deadline: Symbol("runtime_deadline"),
  caller_interruption: Symbol("caller_interruption"),
  consent_withdrawal: Symbol("consent_withdrawal"),
  session_termination: Symbol("session_termination"),
  runtime_shutdown: Symbol("runtime_shutdown"),
} as const;

export type DiscoveryDiagnostic = z.infer<typeof discoveryDiagnosticSchema>;
export type DiscoveryModelStage = z.infer<typeof discoveryModelStageSchema>;
export type DiscoveryModelObservation = {
  event: DiscoveryModelStage | "model_diagnostic";
  elapsedMs: number;
  providerCompleted?: boolean;
  diagnostic?: DiscoveryDiagnostic;
  httpStatus?: number;
};

export interface DiscoveryControl {
  signal: AbortSignal;
  beforeModel?: () => Promise<boolean>;
  traceId?: string;
  onDiagnosticsWritten?: (elapsedMs: number, confirmed: boolean) => void;
  // Charge the local request allowance conservatively before model entry.
  onModelRequested?: (() => void) | undefined;
  questionHistory?: readonly string[];
  questionAttempts?: readonly DiscoveryQuestion[];
  precedingQuestion?: QuestionContext | undefined;
  recentExchanges?: readonly QuestionAnswerLink[];
  modelWindowAvailable?: (() => boolean) | undefined;
  controlWindowAvailable?: (() => boolean) | undefined;
  requestsRemaining?: number;
  consecutiveFailures?: number;
}

export interface DiscoveryRepositoryPort {
  loadTurn(
    input: DiscoveryTurnRequest,
    signal: AbortSignal,
  ): Promise<
    OperationResult<{
      context: AuthoritativeTurnContext;
      liveUntil: number;
      previousCommit?: TurnChanges | undefined;
    }>
  >;
  applyTurnChanges(
    command: ValidatedTurnApplication,
    input: DiscoveryTurnRequest,
    signal: AbortSignal,
  ): Promise<
    OperationResult<TurnChanges> | { ok: false; code: "commit_unconfirmed" }
  >;
}

export interface DiscoveryUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  reasoningTokens?: number;
  estimatedMicroUsd?: number;
}

export type DiscoveryModelAccounting = {
  usage?: DiscoveryUsage | undefined;
  accounting?: OpenAiResponseAccounting | undefined;
};

export interface DiscoveryAnalysisModel {
  readonly modelId: string;
  readonly modelProfileId?: string;
  analyzeTurn(
    context: AnalysisContext,
    signal: AbortSignal,
    observe?: (event: DiscoveryModelObservation) => void,
    // Check the owner's cutoff and signal expiry without a new timer.
    isExecutionActive?: () => boolean,
  ): Promise<
    DiscoveryModelAccounting &
      (
        | { ok: true; value: AnalyzeTurnResult }
        | { ok: false; category: ProviderFailureCategory | "cancelled" }
      )
  >;
}

export const questionIntentSchema = z.enum([
  "clarify",
  "clarify_stop",
  "confirm",
  "investigate_contradiction",
  "explore_exception",
  "resolve_gap",
  "explore_dimension",
]);
export type QuestionIntent = z.infer<typeof questionIntentSchema>;

export interface DiscoveryQuestion {
  intent: QuestionIntent;
  key: string;
  speech: string;
  attempt?: number;
  sourceTurnId?: string;
  answer?: "unknown" | "answered";
}

export interface QuestionContext {
  question: DiscoveryQuestion;
  delivery: NonNullable<ConversationTurn["deliveryStatus"]> | "unknown";
  assistantEventId?: string;
  interrupted: boolean;
}

export interface QuestionAnswerLink {
  answerTurnId: string;
  preceding: QuestionContext;
}

export { discoveryCompletionAssessmentSchema } from "@handovr/contracts";
export type { DiscoveryCompletionAssessment } from "@handovr/contracts";

export const closureReasonSchema = z.enum([
  "caller_stop",
  "caller_intent_unclear",
  "duration_expired",
  "request_budget",
  "coverage_target",
  "failure_budget",
  "questions_exhausted",
]);
export type ClosureReason = z.infer<typeof closureReasonSchema>;

export const discoveryFailureSchema = z.enum([
  "timeout",
  "invalid_output",
  "rate_limit",
  "provider_unavailable",
  "invalid_evidence",
  "invalid_claim_reference",
  "scope_conflict",
  "revision_conflict",
  "consent_withdrawn",
  "consent_required",
  "lifecycle_closed",
  "authority_lost",
  "configuration_error",
  "context_budget",
  "persistence_failure",
  "commit_unconfirmed",
]);
export type DiscoveryFailure = z.infer<typeof discoveryFailureSchema>;

export type DiscoveryOutcome =
  | { kind: "continue"; question: DiscoveryQuestion; committed: TurnChanges }
  | { kind: "clarify_intent"; question: DiscoveryQuestion }
  | { kind: "resume_discovery"; question: DiscoveryQuestion }
  | {
      kind: "close";
      reason: ClosureReason;
      completion?: DiscoveryCompletionAssessment;
      speech?: string;
      committed?: TurnChanges;
    }
  | { kind: "replay"; committed: TurnChanges }
  | { kind: "cancelled"; committed?: TurnChanges }
  | {
      kind: "failure";
      reason: DiscoveryFailure;
      committed?: TurnChanges;
      question?: DiscoveryQuestion;
      close?: "failure_budget";
      completion?: DiscoveryCompletionAssessment;
    };

export type DiscoveryExecutor = (
  input: DiscoveryTurnRequest,
  control: DiscoveryControl,
) => Promise<DiscoveryOutcome>;
