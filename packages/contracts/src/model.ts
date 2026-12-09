import { z } from "zod";
import { domainIdSchema } from "./common.js";
import { claimTypeSchema, confidenceSchema } from "./claims.js";
import {
  dimensionAssessmentSchema,
  discoveryDimensionIdSchema,
} from "./discovery.js";

// Proposal references never identify persisted claims; applications resolve them
// within the current response only, after validating all authoritative references.
export const proposalRefSchema = z.string().regex(/^proposal:[A-Za-z0-9_-]+$/);
const persistedClaimRefSchema = domainIdSchema.refine(
  (value) => value.startsWith("claim:"),
  "Expected a claim identifier",
);
const turnRefSchema = domainIdSchema.refine(
  (value) => value.startsWith("turn:"),
  "Expected a turn identifier",
);
const claimReferenceSchema = z.union([
  persistedClaimRefSchema,
  proposalRefSchema,
]);
const text = (max: number) => z.string().trim().min(1).max(max);

export const proposedKnowledgeClaimSchema = z
  .object({
    proposalRef: proposalRefSchema,
    type: claimTypeSchema,
    statement: text(4000),
    sourceTurnIds: z.array(turnRefSchema).min(1).max(100),
    confidence: confidenceSchema,
    uncertainty: text(1000).optional(),
  })
  .strict();
export const proposedKnowledgeGapSchema = z
  .object({
    dimensionId: discoveryDimensionIdSchema,
    description: text(2000),
    followUpQuestion: text(1000),
    suggestedPriority: z.enum(["critical", "high", "medium", "low"]),
    relatedClaimRefs: z.array(claimReferenceSchema).max(100),
  })
  .strict();
export const proposedContradictionSchema = z
  .object({
    claimRefs: z.array(claimReferenceSchema).min(2).max(100),
    description: text(2000),
  })
  .strict();
export const proposedCoverageUpdateSchema = dimensionAssessmentSchema.strict();
export const proposedNextActionSchema = z.enum([
  "continue",
  "ask_follow_up",
  "close",
  "request_clarification",
]);
export const analyzeTurnResultSchema = z
  .object({
    newClaims: z.array(proposedKnowledgeClaimSchema).max(100),
    confirmedClaimIds: z.array(persistedClaimRefSchema).max(100),
    potentialContradictions: z.array(proposedContradictionSchema).max(100),
    newGaps: z.array(proposedKnowledgeGapSchema).max(100),
    resolvedGaps: z
      .array(
        z
          .object({
            gapId: domainIdSchema.refine((value) => value.startsWith("gap:")),
            supportingClaimRefs: z.array(claimReferenceSchema).min(1).max(100),
          })
          .strict(),
      )
      .max(100),
    coverageUpdates: z.array(proposedCoverageUpdateSchema).max(12),
    proposedNextAction: proposedNextActionSchema,
    callerIntent: z
      .object({
        intent: z.enum(["stop", "clarify"]),
        turnId: turnRefSchema,
        excerpt: text(300),
      })
      .strict()
      .optional(),
    spokenResponse: text(4000),
  })
  .strict()
  .superRefine((value, context) => {
    const refs = new Set(value.newClaims.map((claim) => claim.proposalRef));
    if (refs.size !== value.newClaims.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Duplicate proposal reference",
      });
    const used = [
      ...value.newGaps.flatMap((gap) => gap.relatedClaimRefs),
      ...value.potentialContradictions.flatMap((item) => item.claimRefs),
      ...value.resolvedGaps.flatMap((gap) => gap.supportingClaimRefs),
    ];
    for (const ref of used) {
      if (ref.startsWith("proposal:") && !refs.has(ref))
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Unknown proposal reference: ${ref}`,
        });
    }
  });
export type AnalyzeTurnResult = z.infer<typeof analyzeTurnResultSchema>;
