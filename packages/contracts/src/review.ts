import { z } from "zod";
import { domainIdSchema, revisionSchema, timestampSchema } from "./common.js";
import { reviewStatusSchema } from "./artifacts.js";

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
      editedValue: z.record(z.unknown()),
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
