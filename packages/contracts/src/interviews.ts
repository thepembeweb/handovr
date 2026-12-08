import { z } from "zod";
import { domainIdSchema, timestampSchema, revisionSchema } from "./common.js";

export const interviewStatusSchema = z.enum([
  "created",
  "connecting",
  "awaiting_consent",
  "active",
  "completed",
  "interrupted",
  "processing",
  "review_ready",
  "failed",
  "cancelled",
]);
export const consentStatusSchema = z.enum([
  "pending",
  "granted",
  "declined",
  "withdrawn",
]);
export const invitationSchema = z.object({
  id: domainIdSchema,
  interviewId: domainIdSchema,
  participantId: domainIdSchema,
  expiresAt: timestampSchema,
  isLocked: z.boolean(),
  failedAttempts: z.number().int().nonnegative(),
});
export const providerCallReferenceSchema = z.object({
  provider: z.literal("twilio"),
  callId: z.string().min(1),
  sessionId: z.string().min(1).optional(),
});
export const interviewSchema = z
  .object({
    id: domainIdSchema,
    projectId: domainIdSchema,
    participantId: domainIdSchema,
    status: interviewStatusSchema,
    consentStatus: consentStatusSchema,
    consentDisclosureVersion: z.string().min(1).optional(),
    invitation: invitationSchema,
    providerCall: providerCallReferenceSchema.optional(),
    defaultDurationSeconds: z.number().int().positive(),
    maxDurationSeconds: z.number().int().positive(),
    startedAt: timestampSchema.optional(),
    endedAt: timestampSchema.optional(),
    terminationReason: z
      .enum([
        "completed",
        "interruption",
        "timeout",
        "provider_error",
        "cancelled",
        "consent_declined",
      ])
      .optional(),
    revision: revisionSchema,
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
  })
  .refine((value) => value.maxDurationSeconds >= value.defaultDurationSeconds, {
    message: "maximum duration must be at least the default duration",
  });
