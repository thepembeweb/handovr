import { z } from "zod";
import { domainIdSchema } from "./common.js";
import { knowledgeClaimSchema } from "./claims.js";
import { knowledgeGapSchema, potentialContradictionSchema } from "./gaps.js";
import { discoveryDimensionIdSchema } from "./discovery.js";

export const analyzeTurnResultSchema = z.object({
  newClaims: z.array(
    knowledgeClaimSchema.omit({
      projectId: true,
      interviewId: true,
      revision: true,
      createdAt: true,
      updatedAt: true,
    }),
  ),
  confirmedClaimIds: z.array(domainIdSchema),
  potentialContradictions: z.array(
    potentialContradictionSchema.omit({
      id: true,
      projectId: true,
      interviewId: true,
      createdAt: true,
      updatedAt: true,
    }),
  ),
  newGaps: z.array(
    knowledgeGapSchema.omit({
      id: true,
      projectId: true,
      interviewId: true,
      revision: true,
      createdAt: true,
      updatedAt: true,
    }),
  ),
  resolvedGapIds: z.array(domainIdSchema),
  coverageUpdates: z.array(
    z.object({
      dimensionId: discoveryDimensionIdSchema,
      state: z.enum(["unexplored", "partial", "addressed", "not_applicable"]),
      evidenceTurnIds: z.array(domainIdSchema),
      reason: z.string().optional(),
    }),
  ),
  proposedNextAction: z.enum([
    "continue",
    "ask_follow_up",
    "close",
    "request_clarification",
  ]),
  spokenResponse: z.string().min(1).max(4000),
});
