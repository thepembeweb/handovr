import { z } from "zod";
import { domainIdSchema, revisionSchema, timestampSchema } from "./common.js";
import { reviewStatusSchema } from "./artifacts.js";
import { claimTypeSchema } from "./claims.js";

export const reviewActionSchema = z
  .discriminatedUnion("action", [
    z.object({
      action: z.literal("approve"),
      targetId: domainIdSchema,
      expectedRevision: revisionSchema,
    }),
    z.object({
      action: z.literal("edit"),
      targetId: domainIdSchema,
      expectedRevision: revisionSchema,
      editedValue: z
        .object({
          statement: z.string().trim().min(1).max(4000).optional(),
          type: claimTypeSchema.optional(),
          sourceTurnIds: z.array(domainIdSchema).min(1).optional(),
          uncertainty: z.string().max(1000).optional(),
        })
        .strict()
        .refine(
          (value) => Object.keys(value).length > 0,
          "An edit must change at least one field",
        ),
    }),
    z.object({
      action: z.literal("reject"),
      targetId: domainIdSchema,
      expectedRevision: revisionSchema,
    }),
    z.object({
      action: z.literal("request_clarification"),
      targetId: domainIdSchema,
      expectedRevision: revisionSchema,
    }),
  ])
  .and(
    z.object({
      reviewerId: domainIdSchema,
      timestamp: timestampSchema,
      explanation: z.string().max(2000).optional(),
    }),
  );

export const reviewResultSchema = z.object({
  targetId: domainIdSchema,
  resultingStatus: reviewStatusSchema,
  revision: revisionSchema,
  reviewerId: domainIdSchema,
  timestamp: timestampSchema,
  staleArtifacts: z.array(domainIdSchema),
});

export const claimReviewAuditEventSchema = z.object({
  id: domainIdSchema,
  projectId: domainIdSchema,
  interviewId: domainIdSchema,
  claimId: domainIdSchema,
  reviewerId: domainIdSchema,
  action: z.enum(["approve", "edit", "reject", "request_clarification"]),
  expectedRevision: revisionSchema,
  resultingRevision: revisionSchema,
  timestamp: timestampSchema,
  explanation: z.string().max(2000).optional(),
});
