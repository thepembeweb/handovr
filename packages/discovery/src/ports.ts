import { z } from "zod";
import {
  type Artifact,
  type ArtifactProposal,
  type AnalyzeTurnResult,
  type AuthenticatedUserContext,
  type ConversationTurn,
  type EligibleSmeTurn,
  type DiscoveryState,
  type KnowledgeClaim,
  type KnowledgeGap,
  type Participant,
  type PotentialContradiction,
  type Project,
  type OperationFailure,
  type InvitationAdmissionInput,
  type JobClaimInput,
  type JobCompletionInput,
  type PersistFinalTurnInput,
  type ClaimReviewInput,
  type TurnChanges,
  interviewSchema,
  invitationSchema,
  projectCreationRequestSchema,
  voiceEventSchema,
  voiceCommandSchema,
  durableJobSchema,
  usageEventSchema,
  executionEventSchema,
  claimReviewAuditEventSchema,
} from "@handovr/contracts";
import type { ValidatedTurnApplication } from "./turn-application.js";

type Interview = z.infer<typeof interviewSchema>;
type Invitation = z.infer<typeof invitationSchema>;
type Job = z.infer<typeof durableJobSchema>;
type UsageEvent = z.infer<typeof usageEventSchema>;
type ExecutionEvent = z.infer<typeof executionEventSchema>;
type Scope = { projectId: string; interviewId: string };
export type OperationResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: OperationFailure };
export type ProviderFailureCategory =
  | "timeout"
  | "invalid_output"
  | "rate_limit"
  | "provider_unavailable";
export type ProviderResult<T> =
  | { ok: true; value: T }
  | { ok: false; category: ProviderFailureCategory };

export interface VoiceProviderPort {
  normalizeEvent(payload: unknown): z.infer<typeof voiceEventSchema>;
  sendCommand(
    command: z.infer<typeof voiceCommandSchema>,
  ): Promise<ProviderResult<void>>;
}
export interface AnalyzeTurnRequest {
  interview: Interview;
  currentTurn: EligibleSmeTurn;
  conversation: readonly ConversationTurn[];
  profileId: "business-process-v1";
  claims: readonly KnowledgeClaim[];
  gaps: readonly KnowledgeGap[];
  discovery: DiscoveryState;
  constraints: readonly string[];
}
export interface ArtifactGenerationRequest {
  interview: Interview;
  turns: readonly ConversationTurn[];
  claims: readonly KnowledgeClaim[];
  gaps: readonly KnowledgeGap[];
  contradictions: readonly PotentialContradiction[];
}
export interface ModelProviderPort {
  analyzeTurn(
    input: AnalyzeTurnRequest,
  ): Promise<ProviderResult<AnalyzeTurnResult>>;
  generateArtifacts(
    input: ArtifactGenerationRequest,
  ): Promise<ProviderResult<readonly ArtifactProposal[]>>;
}
export interface ClockPort {
  now(): Date;
}
export interface IdGeneratorPort {
  generate(prefix: string): string;
}
export interface ProjectRepository {
  create(
    input: z.infer<typeof projectCreationRequestSchema>,
    creator: AuthenticatedUserContext,
  ): Promise<OperationResult<Project>>;
  findById(projectId: string): Promise<OperationResult<Project>>;
}
export interface ParticipantRepository {
  find(
    projectId: string,
    participantId: string,
  ): Promise<OperationResult<Participant>>;
}
export interface InterviewRepository {
  find(scope: Scope): Promise<OperationResult<Interview>>;
  admit(
    input: InvitationAdmissionInput,
  ): Promise<OperationResult<{ interview: Interview; invitation: Invitation }>>;
}
export interface ConversationTurnRepository {
  persistFinalTurn(
    input: PersistFinalTurnInput,
  ): Promise<OperationResult<ConversationTurn>>;
  listFinalTurns(
    scope: Scope,
  ): Promise<OperationResult<readonly ConversationTurn[]>>;
}
export interface ClaimRepository {
  applyTurnChanges(
    input: ValidatedTurnApplication,
  ): Promise<OperationResult<TurnChanges>>;
  reviewAndInvalidate(input: ClaimReviewInput): Promise<
    OperationResult<{
      claim: KnowledgeClaim;
      staleArtifactIds: readonly string[];
      auditEvent: z.infer<typeof claimReviewAuditEventSchema>;
    }>
  >;
}
export interface DiscoveryRepository {
  find(scope: Scope): Promise<OperationResult<DiscoveryState>>;
}
export interface GapRepository {
  list(scope: Scope): Promise<
    OperationResult<{
      gaps: readonly KnowledgeGap[];
      contradictions: readonly PotentialContradiction[];
    }>
  >;
}
export interface ArtifactRepository {
  find(scope: Scope, artifactId: string): Promise<OperationResult<Artifact>>;
}
export interface JobRepository {
  claim(input: JobClaimInput): Promise<OperationResult<Job>>;
  complete(input: JobCompletionInput): Promise<OperationResult<Job>>;
  fail(input: JobCompletionInput): Promise<OperationResult<Job>>;
}
export interface UsageRepository {
  record(event: UsageEvent): Promise<OperationResult<void>>;
}
export interface ExecutionEventRepository {
  record(event: ExecutionEvent): Promise<OperationResult<void>>;
}
