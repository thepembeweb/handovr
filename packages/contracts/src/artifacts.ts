import { z } from "zod";
import { domainIdSchema, revisionSchema, timestampSchema } from "./common.js";
import { knowledgeClaimSchema } from "./claims.js";
import { eligibleSmeTurnSchema } from "./conversation.js";
import { knowledgeGapSchema, potentialContradictionSchema } from "./gaps.js";
import { discoveryCompletionAssessmentSchema } from "./discovery.js";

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

export const generationLimitationSchema = z.enum([
  "no_eligible_claims",
  "unapproved_claims",
  "ineligible_knowledge",
  "actionable_gaps",
  "unresolved_disagreements",
  "discovery_incomplete",
  "discovery_assessment_unavailable",
]);
export type GenerationLimitation = z.infer<typeof generationLimitationSchema>;
const sourceReadinessSchema = z
  .object({
    historicalCoverage: z.number().min(0).max(100).optional(),
    historicalCompletion: discoveryCompletionAssessmentSchema.optional(),
    terminationReason: z.string().optional(),
    limitations: z.array(generationLimitationSchema),
  })
  .strict();
const artifactSourceSchema = sourceReadinessSchema.extend({
  jobId: domainIdSchema,
  discoveryRevision: revisionSchema,
  reviewRevision: revisionSchema,
  evidenceSequence: z.number().int().positive().safe(),
});
const claimEvidenceSchema = artifactClaimDependencySchema.extend({
  reviewStatus: knowledgeClaimSchema.shape.reviewStatus,
  sourceTurnIds: z.array(domainIdSchema).min(1),
});
const qualifiedDependencySchema = z
  .object({
    claimId: domainIdSchema,
    revision: revisionSchema,
    reviewStatus: knowledgeClaimSchema.shape.reviewStatus,
    eligibility: z.enum([
      "eligible",
      "rejected",
      "superseded",
      "clarification_required",
      "ineligible_evidence",
    ]),
  })
  .strict();
const gapDetailsSchema = z
  .object({
    gaps: z.array(
      knowledgeGapSchema.extend({
        relatedDependencies: z.array(qualifiedDependencySchema),
        resolutionDependencies: z.array(qualifiedDependencySchema),
        generationDisposition: z.enum([
          "actionable",
          "historical",
          "supported_resolution",
          "reassess_resolution",
        ]),
      }),
    ),
    contradictions: z.array(
      potentialContradictionSchema.extend({
        competingDependencies: z.array(qualifiedDependencySchema),
        generationDisposition: z.enum([
          "unresolved",
          "historical",
          "historical_support_changed",
        ]),
      }),
    ),
    historicalDependencies: z.array(
      qualifiedDependencySchema.extend({
        historicalStatement: z.string().min(1).max(4000),
        use: z.literal("historical_only"),
      }),
    ),
  })
  .strict();
const graphEntityKind = z.enum([
  "process",
  "activity",
  "role",
  "team",
  "system",
  "document",
  "business_rule",
  "decision",
  "exception",
  "control",
  "risk",
]);
const graphRelation = z.enum([
  "performs",
  "approves",
  "uses",
  "requires",
  "produces",
  "controls",
  "depends_on",
  "applies_to",
  "precedes",
  "exception_to",
  "stores",
]);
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
    source: artifactSourceSchema.optional(),
  }),
  claimEvidence: z.array(claimEvidenceSchema).optional(),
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
    support: supportSchema,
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
    z
      .object({
        id: domainIdSchema,
        label: text,
        kind: graphEntityKind.optional(),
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
        label: text,
        relation: graphRelation.optional(),
        ...supportFields,
      })
      .strict(),
  ),
});
const gapReportArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("knowledge_gap_report"),
  gapIds: z.array(domainIdSchema),
  contradictionIds: z.array(domainIdSchema),
  details: gapDetailsSchema.optional(),
});
const interviewSummaryArtifactSchema = artifactBaseSchema.extend({
  type: z.literal("interview_summary"),
  sections: z.array(sectionSchema).min(1),
  sourceTurnIds: z.array(domainIdSchema).min(1),
  transcript: z.array(eligibleSmeTurnSchema).min(1).optional(),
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

const [documentProposal, rulesProposal, workflowProposal, graphProposal] =
  artifactProposalShape.options;
const graphNode = graphProposal.shape.nodes.element;
const graphEdge = graphProposal.shape.edges.element;
const workflowNode = workflowProposal.shape.nodes.element;
const workflowEdge = workflowProposal.shape.edges.element;
const rule = rulesProposal.shape.rules.element;
const labelText = z.string().trim().min(1).max(300);
const artifactText = z.string().trim().min(1).max(2000);
const boundedRefs = z.array(domainIdSchema.max(128)).max(24);
const boundedElement = { sourceClaimIds: boundedRefs };

// A fixed object keeps every core kind required in the provider wire schema.
export const artifactSynthesisSchema = z
  .object({
    document: documentProposal.extend({
      sections: z
        .array(
          sectionSchema.extend({
            ...boundedElement,
            content: artifactText,
            uncertainty: labelText.optional(),
          }),
        )
        .min(1)
        .max(48),
    }),
    rules: rulesProposal.extend({
      rules: z
        .array(
          rule.extend({
            ...boundedElement,
            id: domainIdSchema.max(128),
            conditions: z.array(artifactText).max(12),
            obligation: artifactText,
            exceptions: z.array(artifactText).max(12),
            thresholds: z
              .array(
                z
                  .object({ value: z.number().finite(), unit: labelText })
                  .strict(),
              )
              .max(12),
          }),
        )
        .max(40),
    }),
    workflow: workflowProposal.extend({
      nodes: z
        .array(
          workflowNode.extend({
            ...boundedElement,
            id: domainIdSchema.max(128),
            label: labelText,
          }),
        )
        .max(64),
      edges: z
        .array(
          workflowEdge.extend({
            ...boundedElement,
            id: domainIdSchema.max(128),
            from: domainIdSchema.max(128),
            to: domainIdSchema.max(128),
            condition: labelText.optional(),
          }),
        )
        .max(96),
      unknownBranches: z
        .array(
          z
            .object({
              nodeId: domainIdSchema.max(128),
              description: labelText,
            })
            .strict(),
        )
        .max(32),
    }),
    graph: graphProposal.extend({
      nodes: z
        .array(
          graphNode.extend({
            ...boundedElement,
            id: domainIdSchema.max(128),
            label: labelText,
            kind: graphEntityKind,
          }),
        )
        .max(64),
      edges: z
        .array(
          graphEdge.extend({
            ...boundedElement,
            id: domainIdSchema.max(128),
            from: domainIdSchema.max(128),
            to: domainIdSchema.max(128),
            label: labelText,
            relation: graphRelation,
          }),
        )
        .max(96),
    }),
  })
  .strict();
export type ArtifactSynthesis = z.infer<typeof artifactSynthesisSchema>;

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
