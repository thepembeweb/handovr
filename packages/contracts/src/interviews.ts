import { z } from "zod";
import { domainIdSchema, timestampSchema, revisionSchema } from "./common.js";
import { consentRecordSchema } from "./identity.js";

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
  failedAttempts: z.number().int().nonnegative().safe(),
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
    consentDisclosureVersion: z.string().trim().min(1).max(40).optional(),
    consentRecord: consentRecordSchema.optional(),
    invitation: invitationSchema,
    providerCall: providerCallReferenceSchema.optional(),
    defaultDurationSeconds: z.number().int().positive().safe(),
    maxDurationSeconds: z.number().int().positive().safe(),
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
  })
  .superRefine((value, ctx) => {
    if (
      value.invitation.interviewId !== value.id ||
      value.invitation.participantId !== value.participantId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Invitation does not match interview scope",
      });
    }
    if (
      value.consentRecord &&
      (value.consentRecord.interviewId !== value.id ||
        value.consentRecord.participantId !== value.participantId ||
        value.consentRecord.disclosureVersion !==
          value.consentDisclosureVersion ||
        !value.consentRecord.scopeAccepted)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Consent record does not match interview",
      });
    }
    if (
      (value.consentStatus === "granted" ||
        value.consentStatus === "withdrawn") &&
      (!value.consentDisclosureVersion || !value.consentRecord)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Granted or withdrawn consent requires a matching record",
      });
    }
    if (
      value.status === "active" &&
      (value.consentStatus !== "granted" ||
        !value.consentDisclosureVersion ||
        !value.consentRecord)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Active interviews require a matching granted consent record",
      });
    }
    if (
      ["created", "connecting"].includes(value.status) &&
      value.consentStatus !== "pending"
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Consent cannot precede admission",
      });
    }
    if (
      value.status === "completed" &&
      !["granted", "withdrawn"].includes(value.consentStatus)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Completed discovery requires recorded consent",
      });
    }
  });
