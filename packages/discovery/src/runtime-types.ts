import type { AnalyzeTurnResult, TurnChanges } from "@handovr/contracts";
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
  })
  .strict();

export type DiscoveryTurnRequest = z.infer<typeof discoveryTurnRequestSchema>;

export interface DiscoveryControl {
  signal: AbortSignal;
  questionHistory?: readonly string[];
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
  ): Promise<OperationResult<TurnChanges>>;
}

export interface DiscoveryUsage {
  inputTokens: number;
  outputTokens: number;
  estimatedMicroUsd?: number;
}

export interface DiscoveryAnalysisModel {
  readonly modelId: string;
  analyzeTurn(
    context: AnalysisContext,
    signal: AbortSignal,
  ): Promise<
    | { ok: true; value: AnalyzeTurnResult; usage?: DiscoveryUsage | undefined }
    | {
        ok: false;
        category: ProviderFailureCategory | "cancelled";
        usage?: DiscoveryUsage | undefined;
      }
  >;
}

export type QuestionIntent =
  | "clarify"
  | "confirm"
  | "investigate_contradiction"
  | "explore_exception"
  | "resolve_gap"
  | "explore_dimension";

export interface DiscoveryQuestion {
  intent: QuestionIntent;
  key: string;
  speech: string;
}

export type ClosureReason =
  | "caller_stop"
  | "duration_expired"
  | "request_budget"
  | "coverage_target"
  | "failure_budget"
  | "questions_exhausted";

export type DiscoveryFailure =
  | ProviderFailureCategory
  | "invalid_evidence"
  | "invalid_claim_reference"
  | "scope_conflict"
  | "revision_conflict"
  | "consent_withdrawn"
  | "consent_required"
  | "lifecycle_closed"
  | "authority_lost"
  | "configuration_error"
  | "context_budget"
  | "persistence_failure";

export type DiscoveryOutcome =
  | { kind: "continue"; question: DiscoveryQuestion; committed: TurnChanges }
  | {
      kind: "close";
      reason: ClosureReason;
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
    };

export type DiscoveryExecutor = (
  input: DiscoveryTurnRequest,
  control: DiscoveryControl,
) => Promise<DiscoveryOutcome>;
