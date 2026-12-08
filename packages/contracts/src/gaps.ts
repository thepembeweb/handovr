import { z } from "zod";
import { domainIdSchema, revisionSchema, timestampSchema } from "./common.js";
import { discoveryDimensionIdSchema } from "./discovery.js";

export const knowledgeGapSchema = z.object({
  id: domainIdSchema,
  projectId: domainIdSchema,
  interviewId: domainIdSchema,
  dimensionId: discoveryDimensionIdSchema,
  description: z.string().min(1).max(2000),
  followUpQuestion: z.string().min(1).max(1000),
  priority: z.enum(["critical", "high", "medium", "low"]),
  relatedClaimIds: z.array(domainIdSchema),
  resolvingClaimIds: z.array(domainIdSchema),
  status: z.enum(["open", "resolved", "accepted_risk", "closed"]),
  revision: revisionSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export const potentialContradictionSchema = z.object({
  id: domainIdSchema,
  projectId: domainIdSchema,
  interviewId: domainIdSchema,
  claimIds: z.array(domainIdSchema).min(2),
  description: z.string().min(1).max(2000),
  resolutionStatus: z.enum(["open", "reviewed", "resolved", "dismissed"]),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type KnowledgeGap = z.infer<typeof knowledgeGapSchema>;
export type PotentialContradiction = z.infer<
  typeof potentialContradictionSchema
>;
