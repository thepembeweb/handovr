import { z } from "zod";
import { domainIdSchema, revisionSchema, timestampSchema } from "./common.js";

export const claimTypeSchema = z.enum([
  "fact",
  "entity",
  "relationship",
  "process_step",
  "business_rule",
  "decision",
  "exception",
  "constraint",
  "risk",
  "control",
]);
export const confidenceSchema = z.number().min(0).max(1);
export const knowledgeClaimSchema = z.object({
  id: domainIdSchema,
  projectId: domainIdSchema,
  interviewId: domainIdSchema,
  type: claimTypeSchema,
  statement: z.string().min(1).max(4000),
  sourceTurnIds: z.array(domainIdSchema).min(1),
  confidence: confidenceSchema,
  uncertainty: z.string().max(1000).optional(),
  reviewStatus: z.enum([
    "draft",
    "approved",
    "edited",
    "rejected",
    "clarification_requested",
  ]),
  revision: revisionSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  supersedesClaimId: domainIdSchema.optional(),
});
export type KnowledgeClaim = z.infer<typeof knowledgeClaimSchema>;
