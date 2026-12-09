import { z } from "zod";
import { domainIdSchema as completionIdSchema } from "./common.js";

export const discoveryCompletionAssessmentSchema = z
  .object({
    disposition: z.enum(["sufficient", "incomplete"]),
    coverageScore: z.number().min(0).max(100).optional(),
    unresolvedCriticalGapIds: z.array(completionIdSchema),
    unresolvedContradictionIds: z.array(completionIdSchema),
    exhaustedObjectiveKeys: z.array(z.string().min(1).max(500)),
  })
  .strict();
export type DiscoveryCompletionAssessment = z.infer<
  typeof discoveryCompletionAssessmentSchema
>;
import { domainIdSchema, revisionSchema, timestampSchema } from "./common.js";

export const discoveryDimensionIdSchema = z.enum([
  "purpose",
  "trigger",
  "inputs",
  "outputs",
  "activities",
  "actors",
  "decisions",
  "rules",
  "exceptions",
  "dependencies",
  "controls",
  "ownership",
]);
export const dimensionStateSchema = z.enum([
  "unexplored",
  "partial",
  "addressed",
  "not_applicable",
]);
export const dimensionAssessmentSchema = z.object({
  dimensionId: discoveryDimensionIdSchema,
  state: dimensionStateSchema,
  evidenceTurnIds: z.array(domainIdSchema),
  reason: z.string().max(1000).optional(),
});
export type DimensionAssessment = z.infer<typeof dimensionAssessmentSchema>;
export const discoveryStateSchema = z.object({
  projectId: domainIdSchema,
  interviewId: domainIdSchema,
  profileId: z.literal("business-process-v1"),
  profileVersion: z.literal("1"),
  assessments: z.array(dimensionAssessmentSchema),
  coverageScore: z.number().min(0).max(100).optional(),
  revision: revisionSchema,
  updatedAt: timestampSchema,
});
export type DiscoveryState = z.infer<typeof discoveryStateSchema>;
