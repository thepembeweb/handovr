import { z } from "zod";
import {
  domainIdSchema,
  idempotencyKeySchema,
  revisionSchema,
  timestampSchema,
} from "./common.js";
import { jobTypeSchema } from "./jobs.js";
import { conversationTurnSchema } from "./conversation.js";
import { knowledgeClaimSchema } from "./claims.js";
import { knowledgeGapSchema, potentialContradictionSchema } from "./gaps.js";
import { discoveryStateSchema } from "./discovery.js";
import { userContextSchema } from "./identity.js";
import { reviewActionSchema } from "./review.js";

export const operationFailureSchema = z.enum([
  "not_found",
  "scope_mismatch",
  "revision_conflict",
  "duplicate",
  "invalid_state",
  "invitation_expired",
  "invitation_locked",
  "invitation_consumed",
  "consent_required",
  "lease_lost",
  "consent_withdrawn",
  "persistence_failure",
  "invalid_source",
  "commit_unconfirmed",
  "budget_exhausted",
]);
export const invitationAdmissionInputSchema = z
  .object({
    projectId: domainIdSchema,
    interviewId: domainIdSchema,
    invitationId: domainIdSchema,
    participantId: domainIdSchema,
    providerCallId: z.string().min(1).max(256),
    candidateCode: z.string().min(1).max(128),
    at: timestampSchema,
    maxAttempts: z.number().int().positive().safe(),
  })
  .strict();
export const jobClaimInputSchema = z
  .object({
    jobId: domainIdSchema,
    type: jobTypeSchema,
    leaseOwner: z.string().min(1).max(128),
    leaseToken: z.string().min(8).max(128),
    leaseExpiresAt: timestampSchema,
    now: timestampSchema,
  })
  .strict()
  .refine(
    (value) => Date.parse(value.leaseExpiresAt) > Date.parse(value.now),
    "Lease must expire in the future",
  );
export const jobCompletionInputSchema = z
  .object({
    jobId: domainIdSchema,
    leaseToken: z.string().min(8).max(128),
    now: timestampSchema,
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();
export const persistFinalTurnInputSchema = z
  .object({
    projectId: domainIdSchema,
    interviewId: domainIdSchema,
    turn: conversationTurnSchema,
    idempotencyKey: idempotencyKeySchema,
    expectedInterviewRevision: revisionSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.turn.projectId === value.projectId &&
      value.turn.interviewId === value.interviewId &&
      value.turn.role === "user" &&
      value.turn.finalTranscript,
    "Turn must be completed SME input in the requested scope",
  );
export const turnChangesSchema = z
  .object({
    claims: z.array(knowledgeClaimSchema),
    gaps: z.array(knowledgeGapSchema),
    contradictions: z.array(potentialContradictionSchema),
    discovery: discoveryStateSchema,
  })
  .strict();
export const applyTurnChangesInputSchema = z
  .object({
    projectId: domainIdSchema,
    interviewId: domainIdSchema,
    turnId: domainIdSchema,
    idempotencyKey: idempotencyKeySchema,
    expectedInterviewRevision: revisionSchema,
    changes: turnChangesSchema,
  })
  .strict()
  .refine(
    (value) =>
      [
        value.changes.discovery,
        ...value.changes.claims,
        ...value.changes.gaps,
        ...value.changes.contradictions,
      ].every(
        (record) =>
          record.projectId === value.projectId &&
          record.interviewId === value.interviewId,
      ),
    "Changes must remain within the requested scope",
  );
export const claimReviewInputSchema = z
  .object({
    projectId: domainIdSchema,
    interviewId: domainIdSchema,
    claimId: domainIdSchema,
    expectedRevision: revisionSchema,
    reviewer: userContextSchema,
    action: reviewActionSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.action.targetId === value.claimId &&
      value.action.expectedRevision === value.expectedRevision &&
      value.action.reviewerId === value.reviewer.userId &&
      value.reviewer.role === "knowledge_manager" &&
      value.reviewer.projectIds.includes(value.projectId),
    "Review action must match the scoped reviewer and expected revision",
  );
export type InvitationAdmissionInput = z.infer<
  typeof invitationAdmissionInputSchema
>;
export type JobClaimInput = z.infer<typeof jobClaimInputSchema>;
export type JobCompletionInput = z.infer<typeof jobCompletionInputSchema>;
export type OperationFailure = z.infer<typeof operationFailureSchema>;
export type PersistFinalTurnInput = z.infer<typeof persistFinalTurnInputSchema>;
export type TurnChanges = z.infer<typeof turnChangesSchema>;
export type ApplyTurnChangesInput = z.infer<typeof applyTurnChangesInputSchema>;
export type ClaimReviewInput = z.infer<typeof claimReviewInputSchema>;
