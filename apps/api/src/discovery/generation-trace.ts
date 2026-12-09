import { z } from "zod";
import { artifactLimits } from "./artifact-context.js";

const boundedInteger = (max: number) => z.number().int().min(0).max(max);
export const generationTraceSchema = z
  .object({
    contextBytes: boundedInteger(artifactLimits.inputBytes).optional(),
    model: z.enum(["gpt-4.1-mini-2025-04-14", "scripted"]).optional(),
    promptVersion: z
      .enum(["knowledge-artifacts-v1", "knowledge-artifacts-v2"])
      .optional(),
    actualInvocations: boundedInteger(1).optional(),
    providerResponse: z.enum(["confirmed", "unconfirmed"]).optional(),
    inputTokens: boundedInteger(1_000_000).optional(),
    outputTokens: boundedInteger(artifactLimits.outputTokens).optional(),
    estimatedMicroUsd: z.number().min(0).max(1_000_000).optional(),
    modelMs: boundedInteger(artifactLimits.deadlineMs).optional(),
    usage: z.enum(["known", "unknown"]).optional(),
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
