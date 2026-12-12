import { z } from "zod";

export const legacyOpenAiModel = "gpt-4.1-mini-2025-04-14";
export const miniOpenAiModel = "gpt-5.4-mini-2026-03-17";
export const nanoOpenAiModel = "gpt-5.4-nano-2026-03-17";
export const openAiModelIdSchema = z.enum([
  legacyOpenAiModel,
  "gpt-6-luna",
  miniOpenAiModel,
  nanoOpenAiModel,
]);

export const openAiResponseAccountingSchema = z
  .object({
    returnedModelId: openAiModelIdSchema.optional(),
    modelIdentity: z.enum(["exact_match", "missing", "mismatch", "invalid"]),
    usageReceipt: z.enum(["absent", "valid", "invalid"]),
    usageFailure: z
      .enum([
        "invalid_structure",
        "invalid_token_count",
        "cached_input_exceeds_total",
        "cache_writes_exceed_input",
        "reasoning_exceeds_output",
        "output_limit_exceeded",
        "context_limit_exceeded",
        "inconsistent_total",
      ])
      .optional(),
    pricingAttribution: z.enum(["profile_rates", "unresolved"]),
  })
  .strict();

export type OpenAiResponseAccounting = z.infer<
  typeof openAiResponseAccountingSchema
>;

const isoDate = z.string().date();
export const openAiLifecycleSchema = z
  .object({
    status: z.enum(["active", "deprecated"]),
    verifiedOn: isoDate,
    shutdownDate: isoDate.optional(),
  })
  .readonly();

const reasoningEffortSchema = z.enum([
  "none",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);
const modelSchema = z
  .object({
    modelId: openAiModelIdSchema,
    provider: z.literal("openai"),
    snapshot: z.string().nullable(),
    responsesApi: z.literal(true),
    strictStructuredOutputs: z.literal(true),
    streaming: z.boolean(),
    contextTokens: z.number().int().positive(),
    outputTokens: z.number().int().positive(),
    reasoning: z
      .object({
        efforts: z.array(reasoningEffortSchema).nonempty().readonly(),
        default: reasoningEffortSchema,
      })
      .readonly()
      .nullable(),
    lifecycle: openAiLifecycleSchema,
    pricing: z
      .object({
        currency: z.literal("USD"),
        verifiedOn: isoDate,
        uncachedInputPerMillion: z.number().finite().nonnegative(),
        cachedInputPerMillion: z.number().finite().nonnegative(),
        outputPerMillion: z.number().finite().nonnegative(),
        standardInputUpTo: z.number().int().positive().optional(),
      })
      .readonly(),
  })
  .readonly();

const observedOn = "2026-12-10";
const openAiModels = {
  [legacyOpenAiModel]: modelSchema.parse({
    modelId: legacyOpenAiModel,
    provider: "openai",
    snapshot: legacyOpenAiModel,
    responsesApi: true,
    strictStructuredOutputs: true,
    streaming: true,
    contextTokens: 1_047_576,
    outputTokens: 32_768,
    reasoning: null,
    lifecycle: {
      status: "deprecated",
      shutdownDate: "2027-01-14",
      verifiedOn: observedOn,
    },
    pricing: {
      currency: "USD",
      verifiedOn: observedOn,
      uncachedInputPerMillion: 0.4,
      cachedInputPerMillion: 0.1,
      outputPerMillion: 1.6,
    },
  }),
  "gpt-6-luna": modelSchema.parse({
    modelId: "gpt-6-luna",
    provider: "openai",
    snapshot: null,
    responsesApi: true,
    strictStructuredOutputs: true,
    streaming: true,
    contextTokens: 1_050_000,
    outputTokens: 128_000,
    reasoning: { efforts: reasoningEffortSchema.options, default: "medium" },
    lifecycle: { status: "active", verifiedOn: observedOn },
    pricing: {
      currency: "USD",
      verifiedOn: observedOn,
      uncachedInputPerMillion: 0.1,
      cachedInputPerMillion: 0.01,
      outputPerMillion: 0.5,
      standardInputUpTo: 272_000,
    },
  }),
  [miniOpenAiModel]: modelSchema.parse({
    modelId: miniOpenAiModel,
    provider: "openai",
    snapshot: miniOpenAiModel,
    responsesApi: true,
    strictStructuredOutputs: true,
    streaming: true,
    contextTokens: 400_000,
    outputTokens: 128_000,
    reasoning: {
      efforts: ["none", "low", "medium", "high", "xhigh"],
      default: "none",
    },
    lifecycle: { status: "active", verifiedOn: "2026-12-12" },
    pricing: {
      currency: "USD",
      verifiedOn: "2026-12-12",
      uncachedInputPerMillion: 0.75,
      cachedInputPerMillion: 0.075,
      outputPerMillion: 4.5,
    },
  }),
  [nanoOpenAiModel]: modelSchema.parse({
    modelId: nanoOpenAiModel,
    provider: "openai",
    snapshot: nanoOpenAiModel,
    responsesApi: true,
    strictStructuredOutputs: true,
    streaming: true,
    contextTokens: 400_000,
    outputTokens: 128_000,
    reasoning: {
      efforts: ["none", "low", "medium", "high", "xhigh"],
      default: "none",
    },
    lifecycle: {
      status: "deprecated",
      shutdownDate: "2027-04-01",
      verifiedOn: "2026-12-11",
    },
    pricing: {
      currency: "USD",
      verifiedOn: "2026-12-11",
      uncachedInputPerMillion: 0.2,
      cachedInputPerMillion: 0.02,
      outputPerMillion: 1.25,
    },
  }),
} as const;

export const legacyDiscoveryProfile = "openai-4.1-mini-discovery-v1";
export const legacyArtifactProfile = "openai-4.1-mini-artifact-v1";
export const lunaDiscoveryProfile = "openai-6-luna-discovery-v1";
export const lunaArtifactProfile = "openai-6-luna-artifact-v1";
export const miniDiscoveryProfile = "openai-5.4-mini-discovery-v1";
export const nanoDiscoveryProfile = "openai-5.4-nano-discovery-v1";
export const discoveryModelProfileIdSchema = z.enum([
  legacyDiscoveryProfile,
  lunaDiscoveryProfile,
  miniDiscoveryProfile,
  nanoDiscoveryProfile,
]);
export const artifactModelProfileIdSchema = z.enum([
  legacyArtifactProfile,
  lunaArtifactProfile,
]);
const workloadSchema = z.enum(["discovery", "artifact"]);
const profileSchema = z.object({
  id: discoveryModelProfileIdSchema.or(artifactModelProfileIdSchema),
  version: z.literal(1),
  workload: workloadSchema,
  modelId: openAiModelIdSchema,
  acceptance: z.enum(["legacy", "evaluation_only", "approved"]),
  reasoningEffort: reasoningEffortSchema.optional(),
});

export type OpenAiProfileId = z.infer<typeof profileSchema>["id"];
export type OpenAiWorkload = z.infer<typeof workloadSchema>;
export type OpenAiLifecycle = z.infer<typeof openAiLifecycleSchema>;

const profileDefinitions = {
  [legacyDiscoveryProfile]: {
    workload: "discovery",
    modelId: legacyOpenAiModel,
    acceptance: "legacy",
  },
  [legacyArtifactProfile]: {
    workload: "artifact",
    modelId: legacyOpenAiModel,
    acceptance: "legacy",
  },
  [lunaDiscoveryProfile]: {
    workload: "discovery",
    modelId: "gpt-6-luna",
    acceptance: "evaluation_only",
    reasoningEffort: "none",
  },
  [lunaArtifactProfile]: {
    workload: "artifact",
    modelId: "gpt-6-luna",
    acceptance: "evaluation_only",
    reasoningEffort: "none",
  },
  [miniDiscoveryProfile]: {
    workload: "discovery",
    modelId: miniOpenAiModel,
    acceptance: "evaluation_only",
    reasoningEffort: "none",
  },
  [nanoDiscoveryProfile]: {
    workload: "discovery",
    modelId: nanoOpenAiModel,
    acceptance: "evaluation_only",
    reasoningEffort: "none",
  },
} as const satisfies Record<
  OpenAiProfileId,
  Omit<z.input<typeof profileSchema>, "id" | "version">
>;

export function resolveOpenAiProfile(workload: OpenAiWorkload, id: unknown) {
  const checked =
    workload === "discovery"
      ? discoveryModelProfileIdSchema.safeParse(id)
      : artifactModelProfileIdSchema.safeParse(id);
  if (!checked.success)
    throw new Error("Unknown or incompatible OpenAI workload profile");
  const profile = profileSchema.parse({
    id: checked.data,
    version: 1,
    ...profileDefinitions[checked.data],
  });
  const model = openAiModels[profile.modelId];
  if (
    workload !== profile.workload ||
    (profile.reasoningEffort !== undefined &&
      !model.reasoning?.efforts.includes(profile.reasoningEffort))
  )
    throw new Error("Incompatible OpenAI model profile definition");
  return Object.freeze({ ...profile, model });
}

export function estimateOpenAiMicroUsd(
  modelId: z.infer<typeof openAiModelIdSchema>,
  inputTokens: number,
  outputTokens: number,
  cachedInputTokens = 0,
) {
  const rates = openAiModels[modelId].pricing;
  // USD per million tokens equals micro-USD per token. Existing persisted
  // estimates allow fractional micro-USD. Output already includes reasoning.
  return (
    (inputTokens - cachedInputTokens) * rates.uncachedInputPerMillion +
    cachedInputTokens * rates.cachedInputPerMillion +
    outputTokens * rates.outputPerMillion
  );
}

export function openAiReleaseReadiness(
  profile: {
    acceptance: z.infer<typeof profileSchema>["acceptance"];
    model: { lifecycle?: OpenAiLifecycle };
  },
  dates: { today: string; supportThrough: string; verifiedSince: string },
) {
  const today = isoDate.parse(dates.today);
  const supportThrough = isoDate.parse(dates.supportThrough);
  const verifiedSince = isoDate.parse(dates.verifiedSince);
  if (supportThrough < today || verifiedSince > today)
    throw new Error("Invalid model release dates");
  const metadata = openAiLifecycleSchema.safeParse(profile.model.lifecycle);
  const lifecycle = metadata.data;
  const shutdown = lifecycle?.shutdownDate;
  const availability =
    shutdown && shutdown <= today
      ? "retired"
      : !lifecycle || (lifecycle.status === "deprecated" && !shutdown)
        ? "incomplete"
        : shutdown || lifecycle.status === "deprecated"
          ? "deprecated"
          : "active";
  const conflictsWithHorizon =
    shutdown !== undefined && shutdown <= supportThrough;
  const lifecycleCurrent =
    lifecycle !== undefined &&
    lifecycle.verifiedOn >= verifiedSince &&
    lifecycle.verifiedOn <= today;
  return {
    availability,
    conflictsWithHorizon,
    lifecycleCurrent,
    acceptance: profile.acceptance,
    ready:
      (availability === "active" || availability === "deprecated") &&
      lifecycleCurrent &&
      !conflictsWithHorizon &&
      profile.acceptance === "approved",
  };
}
