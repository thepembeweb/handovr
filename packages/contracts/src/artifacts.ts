import { z } from "zod";
import { domainIdSchema, revisionSchema, timestampSchema } from "./common.js";

export const reviewStatusSchema = z.enum([
  "draft",
  "reviewed",
  "stale",
  "rejected",
]);
export const artifactBaseSchema = z.object({
  id: domainIdSchema,
  projectId: domainIdSchema,
  interviewId: domainIdSchema,
  version: revisionSchema,
  sourceClaimIds: z.array(domainIdSchema),
  reviewStatus: reviewStatusSchema,
  generation: z.object({
    model: z.string().optional(),
    promptVersion: z.string().optional(),
    generatedAt: timestampSchema,
  }),
  staleness: z.object({
    stale: z.boolean(),
    reason: z.string().optional(),
    detectedAt: timestampSchema.optional(),
  }),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export const knowledgeDocumentArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("knowledge_document"),
  content: z.string().min(1),
  inferredSections: z.array(z.string()).default([]),
});
export const businessRulesArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("business_rules"),
  rules: z.array(
    z.object({
      id: domainIdSchema,
      statement: z.string(),
      sourceClaimIds: z.array(domainIdSchema).min(1),
      executable: z.literal(false),
      support: z.enum(["direct", "inferred"]),
    }),
  ),
});
export const workflowArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("process_workflow"),
  nodes: z.array(
    z.object({
      id: domainIdSchema,
      label: z.string(),
      kind: z.enum([
        "activity",
        "actor",
        "decision",
        "unknown",
        "start",
        "end",
      ]),
      sourceClaimIds: z.array(domainIdSchema),
      support: z.enum(["direct", "inferred", "unknown"]),
    }),
  ),
  edges: z.array(
    z.object({
      id: domainIdSchema,
      from: domainIdSchema,
      to: domainIdSchema,
      condition: z.string().optional(),
      sourceClaimIds: z.array(domainIdSchema),
    }),
  ),
  unknownBranches: z.array(
    z.object({ nodeId: domainIdSchema, description: z.string() }),
  ),
});
export const knowledgeGraphArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("knowledge_graph"),
  nodes: z.array(
    z.object({
      id: domainIdSchema,
      label: z.string(),
      sourceClaimIds: z.array(domainIdSchema),
    }),
  ),
  edges: z.array(
    z.object({
      id: domainIdSchema,
      from: domainIdSchema,
      to: domainIdSchema,
      sourceClaimIds: z.array(domainIdSchema),
    }),
  ),
});
export const gapReportArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("knowledge_gap_report"),
  gapIds: z.array(domainIdSchema),
  contradictionIds: z.array(domainIdSchema),
});
export const interviewSummaryArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("interview_summary"),
  content: z.string().min(1),
  sourceTurnIds: z.array(domainIdSchema).min(1),
});

export const artifactSchema = z.discriminatedUnion("type", [
  knowledgeDocumentArtifactSchema,
  businessRulesArtifactSchema,
  workflowArtifactSchema,
  knowledgeGraphArtifactSchema,
  gapReportArtifactSchema,
  interviewSummaryArtifactSchema,
]);
export type Artifact = z.infer<typeof artifactSchema>;
