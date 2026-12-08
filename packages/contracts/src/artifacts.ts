import { z } from "zod";
import { domainIdSchema, revisionSchema, timestampSchema } from "./common.js";

export const reviewStatusSchema = z.enum([
  "draft",
  "reviewed",
  "stale",
  "rejected",
]);
export const supportSchema = z.enum(["direct", "inferred", "unknown"]);
export const artifactClaimDependencySchema = z
  .object({
    claimId: domainIdSchema,
    claimRevision: revisionSchema,
  })
  .strict();
export type ArtifactClaimDependency = z.infer<
  typeof artifactClaimDependencySchema
>;

const supportFields = {
  support: supportSchema,
  sourceClaimIds: z.array(domainIdSchema),
};
const text = z.string().trim().min(1);
const artifactBaseSchema = z.object({
  id: domainIdSchema,
  projectId: domainIdSchema,
  interviewId: domainIdSchema,
  version: revisionSchema,
  claimDependencies: z.array(artifactClaimDependencySchema),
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
const sectionSchema = z
  .object({
    content: text,
    uncertainty: z.string().optional(),
    sourceClaimIds: z.array(domainIdSchema),
    support: z.enum(["direct", "inferred"]),
  })
  .strict();
const knowledgeDocumentArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("knowledge_document"),
  sections: z.array(sectionSchema).min(1),
});
const businessRulesArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("business_rules"),
  rules: z.array(
    z
      .object({
        id: domainIdSchema,
        conditions: z.array(text),
        obligation: text,
        thresholds: z.array(
          z.object({ value: z.number(), unit: text }).strict(),
        ),
        exceptions: z.array(text),
        executable: z.literal(false),
        ...supportFields,
      })
      .strict(),
  ),
});
const workflowArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("process_workflow"),
  nodes: z.array(
    z
      .object({
        id: domainIdSchema,
        label: text,
        kind: z.enum([
          "activity",
          "actor",
          "decision",
          "unknown",
          "start",
          "end",
        ]),
        ...supportFields,
      })
      .strict(),
  ),
  edges: z.array(
    z
      .object({
        id: domainIdSchema,
        from: domainIdSchema,
        to: domainIdSchema,
        condition: z.string().optional(),
        ...supportFields,
      })
      .strict(),
  ),
  unknownBranches: z.array(
    z.object({ nodeId: domainIdSchema, description: text }).strict(),
  ),
});
const knowledgeGraphArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("knowledge_graph"),
  nodes: z.array(
    z.object({ id: domainIdSchema, label: text, ...supportFields }).strict(),
  ),
  edges: z.array(
    z
      .object({
        id: domainIdSchema,
        from: domainIdSchema,
        to: domainIdSchema,
        label: text,
        ...supportFields,
      })
      .strict(),
  ),
});
const gapReportArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("knowledge_gap_report"),
  gapIds: z.array(domainIdSchema),
  contradictionIds: z.array(domainIdSchema),
});
const interviewSummaryArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("interview_summary"),
  sections: z.array(sectionSchema).min(1),
  sourceTurnIds: z.array(domainIdSchema).min(1),
});

const artifactProposalShape = z.discriminatedUnion("type", [
  knowledgeDocumentArtifactSchema.pick({ type: true, sections: true }).strict(),
  businessRulesArtifactSchema.pick({ type: true, rules: true }).strict(),
  workflowArtifactSchema
    .pick({ type: true, nodes: true, edges: true, unknownBranches: true })
    .strict(),
  knowledgeGraphArtifactSchema
    .pick({ type: true, nodes: true, edges: true })
    .strict(),
  gapReportArtifactSchema
    .pick({ type: true, gapIds: true, contradictionIds: true })
    .strict(),
  interviewSummaryArtifactSchema
    .pick({ type: true, sections: true, sourceTurnIds: true })
    .strict(),
]);

const artifactShape = z.discriminatedUnion("type", [
  knowledgeDocumentArtifactSchema,
  businessRulesArtifactSchema,
  workflowArtifactSchema,
  knowledgeGraphArtifactSchema,
  gapReportArtifactSchema,
  interviewSummaryArtifactSchema,
]);

type ArtifactContent = z.infer<typeof artifactProposalShape>;

function validateArtifactStructure(
  artifact: ArtifactContent,
  ctx: z.RefinementCtx,
): void {
  const issue = (message: string) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, message });
  const elements =
    artifact.type === "business_rules"
      ? artifact.rules
      : artifact.type === "process_workflow" ||
          artifact.type === "knowledge_graph"
        ? [...artifact.nodes, ...artifact.edges]
        : artifact.type === "knowledge_document" ||
            artifact.type === "interview_summary"
          ? artifact.sections
          : [];
  for (const element of elements) {
    if (new Set(element.sourceClaimIds).size !== element.sourceClaimIds.length)
      issue("Duplicate element claim reference");
    if (
      (element.support === "direct" || element.support === "inferred") &&
      element.sourceClaimIds.length === 0
    )
      issue("Direct and inferred content requires supporting claims");
    if (element.support === "unknown" && element.sourceClaimIds.length !== 0)
      issue("Unknown content cannot assert claim support");
  }
  if (
    artifact.type === "process_workflow" ||
    artifact.type === "knowledge_graph"
  ) {
    const nodeIds = artifact.nodes.map((node) => node.id);
    const edgeIds = artifact.edges.map((edge) => edge.id);
    if (new Set(nodeIds).size !== nodeIds.length) issue("Duplicate node");
    if (new Set(edgeIds).size !== edgeIds.length) issue("Duplicate edge");
    for (const edge of artifact.edges)
      if (!nodeIds.includes(edge.from) || !nodeIds.includes(edge.to))
        issue("Dangling edge");
    if (artifact.type === "process_workflow") {
      for (const branch of artifact.unknownBranches)
        if (!nodeIds.includes(branch.nodeId)) issue("Invalid unknown branch");
      for (const node of artifact.nodes) {
        if (
          (node.kind === "start" ||
            node.kind === "end" ||
            node.kind === "unknown") &&
          node.support !== "unknown"
        )
          issue("Structural or unknown nodes must be marked unknown");
      }
    }
  }
}

export const artifactProposalSchema = artifactProposalShape.superRefine(
  validateArtifactStructure,
);
export type ArtifactProposal = z.infer<typeof artifactProposalSchema>;

export const artifactSchema = artifactShape.superRefine((artifact, ctx) => {
  validateArtifactStructure(artifact, ctx);
  const issue = (message: string) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, message });
  const dependencies = artifact.claimDependencies.map((item) => item.claimId);
  if (new Set(dependencies).size !== dependencies.length)
    issue("Duplicate claim dependency");
  const elements =
    artifact.type === "business_rules"
      ? artifact.rules
      : artifact.type === "process_workflow" ||
          artifact.type === "knowledge_graph"
        ? [...artifact.nodes, ...artifact.edges]
        : artifact.type === "knowledge_document" ||
            artifact.type === "interview_summary"
          ? artifact.sections
          : [];
  for (const element of elements)
    for (const id of element.sourceClaimIds)
      if (!dependencies.includes(id)) issue(`Missing dependency: ${id}`);
  if (artifact.type !== "knowledge_gap_report") {
    const referenced = new Set(
      elements.flatMap((element) => element.sourceClaimIds),
    );
    for (const id of dependencies)
      if (!referenced.has(id)) issue(`Unused dependency: ${id}`);
  }
});
export type Artifact = z.infer<typeof artifactSchema>;
