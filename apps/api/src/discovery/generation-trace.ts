import {
  artifactModelProfileIdSchema,
  openAiModelIdSchema,
  openAiResponseAccountingSchema,
} from "@handovr/contracts";
import { z } from "zod";
import { artifactLimits } from "./artifact-context.js";

const boundedInteger = (max: number) => z.number().int().min(0).max(max);
export const generationTraceSchema = z
  .object({
    contextBytes: boundedInteger(artifactLimits.inputBytes).optional(),
    model: openAiModelIdSchema.or(z.literal("scripted")).optional(),
    modelProfileId: artifactModelProfileIdSchema.optional(),
    promptVersion: z
      .enum(["knowledge-artifacts-v1", "knowledge-artifacts-v2"])
      .optional(),
    actualInvocations: boundedInteger(1).optional(),
    providerResponse: z.enum(["confirmed", "unconfirmed"]).optional(),
    inputTokens: boundedInteger(1_050_000).optional(),
    outputTokens: boundedInteger(artifactLimits.outputTokens).optional(),
    cachedInputTokens: boundedInteger(1_050_000).optional(),
    reasoningTokens: boundedInteger(artifactLimits.outputTokens).optional(),
    estimatedMicroUsd: z.number().min(0).max(1_000_000).optional(),
    modelMs: boundedInteger(artifactLimits.deadlineMs).optional(),
    usage: z.enum(["known", "unknown"]).optional(),
    ...openAiResponseAccountingSchema.partial().shape,
    validation: z.enum(["passed", "failed"]).optional(),
    artifacts: boundedInteger(6).optional(),
    dependencies: boundedInteger(600).optional(),
    publication: z.enum(["committed", "uncertain", "rejected"]).optional(),
    reconciliation: z.enum(["confirmed", "replayed", "unresolved"]).optional(),
    outcome: z
      .enum([
        "context_limit",
        "invalid_output",
        "invalid_evidence",
        "unsafe_content",
        "invalid_rule",
        "invalid_graph",
        "invalid_source",
        "rate_limit",
        "provider_unavailable",
        "timeout",
        "cancelled",
        "not_found",
        "scope_mismatch",
        "lease_lost",
        "invalid_state",
        "duplicate",
        "persistence_failure",
        "revision_conflict",
        "consent_withdrawn",
        "consent_required",
        "commit_unconfirmed",
        "invocation_unconfirmed",
        "budget_exhausted",
      ])
      .optional(),
  })
  .strict();
export type GenerationTrace = z.infer<typeof generationTraceSchema>;
