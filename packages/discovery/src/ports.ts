import { z } from "zod";
import {
  voiceEventSchema,
  voiceCommandSchema,
  analyzeTurnResultSchema,
} from "@handovr/contracts";

export type ProviderFailureCategory =
  | "timeout"
  | "invalid_output"
  | "rate_limit"
  | "provider_unavailable";

export interface VoiceProviderPort {
  normalizeEvent(payload: unknown): z.infer<typeof voiceEventSchema>;
  sendCommand(command: z.infer<typeof voiceCommandSchema>): Promise<void>;
}

export interface ModelProviderPort {
  analyzeTurn(input: unknown): Promise<z.infer<typeof analyzeTurnResultSchema>>;
  generateArtifacts(input: unknown): Promise<unknown>;
}

export interface ClockPort {
  now(): Date;
}
export interface IdGeneratorPort {
  generate(prefix: string): string;
}

export interface ProjectRepository {
  create(input: unknown): Promise<unknown>;
  findById(projectId: string): Promise<unknown | undefined>;
}
export interface InterviewRepository {
  admit(
    invitationId: string,
    codeHash: string,
    callId: string,
  ): Promise<unknown>;
  findById(interviewId: string): Promise<unknown | undefined>;
}
export interface ConversationTurnRepository {
  persistFinalTurn(input: unknown): Promise<unknown>;
  listFinalTurns(interviewId: string): Promise<unknown[]>;
}
export interface ClaimRepository {
  applyTurnChanges(interviewId: string, input: unknown): Promise<unknown>;
  review(input: unknown): Promise<unknown>;
}
export interface DiscoveryRepository {
  updateCoverage(interviewId: string, input: unknown): Promise<unknown>;
}
export interface ArtifactRepository {
  create(input: unknown): Promise<unknown>;
  invalidateForClaimChange(claimId: string): Promise<string[]>;
}
export interface JobRepository {
  claim(jobType: string, leaseOwner: string): Promise<unknown | undefined>;
  complete(jobId: string, leaseToken: string): Promise<void>;
  fail(jobId: string, leaseToken: string): Promise<void>;
}
export interface UsageRepository {
  record(input: unknown): Promise<void>;
}
