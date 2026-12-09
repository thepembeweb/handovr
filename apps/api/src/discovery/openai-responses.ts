import {
  estimateOpenAiMicroUsd,
  legacyOpenAiModel,
  openAiModelIdSchema,
  type OpenAiResponseAccounting,
  type resolveOpenAiProfile,
} from "@handovr/contracts";
import type { DiscoveryUsage } from "@handovr/discovery/runtime";
import { z } from "zod";

type Profile = ReturnType<typeof resolveOpenAiProfile>;
const count = z.number().int().nonnegative().safe();
const usageSchema = z.object({
  input_tokens: count,
  output_tokens: count,
  total_tokens: count.optional(),
  input_tokens_details: z
    .object({
      cached_tokens: count,
      cache_write_tokens: count.optional(),
      cache_write_tokens_details: z
        .object({ ttl_12h_tokens: count, ttl_30m_tokens: count })
        .optional(),
    })
    .optional(),
  output_tokens_details: z.object({ reasoning_tokens: count }).optional(),
});
const responseFields = z.object({
  model: z.unknown(),
  usage: z.unknown(),
  status: z.unknown(),
  service_tier: z.unknown(),
});
const modelIdentifier = z
  .string()
  .max(120)
  .regex(/^[a-zA-Z0-9]/u)
  .refine((value) => !/[^a-zA-Z0-9_.-]/u.test(value));
type UsageFailure = NonNullable<OpenAiResponseAccounting["usageFailure"]>;
type UsageReceipt =
  | { state: "absent" }
  | { state: "invalid"; reason: UsageFailure }
  | { state: "valid"; counts: DiscoveryUsage; hasCacheWrites: boolean };

function readUsage(
  raw: unknown,
  profile: Profile,
  outputCeiling: number,
): UsageReceipt {
  if (raw == null) return { state: "absent" };
  const invalid = (reason: UsageFailure): UsageReceipt => ({
    state: "invalid",
    reason,
  });
  const parsed = usageSchema.safeParse(raw);
  if (!parsed.success) {
    const structure = parsed.error.issues.some(
      (issue) =>
        issue.path.length === 0 ||
        [
          "input_tokens_details",
          "output_tokens_details",
          "cache_write_tokens_details",
        ].includes(String(issue.path.at(-1))),
    );
    return invalid(structure ? "invalid_structure" : "invalid_token_count");
  }
  const usage = parsed.data;
  const { input_tokens: inputTokens, output_tokens: outputTokens } = usage;
  const details = usage.input_tokens_details;
  const cachedInputTokens = details?.cached_tokens;
  const reasoningTokens = usage.output_tokens_details?.reasoning_tokens;
  const writeDetails = details?.cache_write_tokens_details;
  const detailedWrites =
    (writeDetails?.ttl_12h_tokens ?? 0) + (writeDetails?.ttl_30m_tokens ?? 0);
  const cacheWrites = details?.cache_write_tokens ?? detailedWrites;
  if ((cachedInputTokens ?? 0) > inputTokens)
    return invalid("cached_input_exceeds_total");
  if (cacheWrites > inputTokens || detailedWrites > cacheWrites)
    return invalid("cache_writes_exceed_input");
  if ((reasoningTokens ?? 0) > outputTokens)
    return invalid("reasoning_exceeds_output");
  if (outputTokens > outputCeiling) return invalid("output_limit_exceeded");
  const total = inputTokens + outputTokens;
  if (total > profile.model.contextTokens)
    return invalid("context_limit_exceeded");
  if (usage.total_tokens !== undefined && usage.total_tokens !== total)
    return invalid("inconsistent_total");
  return {
    state: "valid",
    counts: {
      inputTokens,
      outputTokens,
      ...(cachedInputTokens === undefined ? {} : { cachedInputTokens }),
      ...(reasoningTokens === undefined ? {} : { reasoningTokens }),
    },
    hasCacheWrites: cacheWrites > 0,
  };
}

export function readOpenAiResponseAccounting(
  payload: unknown,
  profile: Profile,
  outputCeiling: number,
) {
  const fields = responseFields.safeParse(payload).data;
  const rawModel = fields?.model;
  const returnedModelId = openAiModelIdSchema.safeParse(rawModel).data;
  const modelIdentity: OpenAiResponseAccounting["modelIdentity"] =
    returnedModelId === profile.modelId
      ? "exact_match"
      : rawModel === undefined
        ? "missing"
        : modelIdentifier.safeParse(rawModel).success
          ? "mismatch"
          : "invalid";
  const receipt = readUsage(fields?.usage, profile, outputCeiling);
  let usage: DiscoveryUsage | undefined =
    receipt.state === "valid" ? receipt.counts : undefined;
  const standardTier =
    fields?.service_tier == null || fields.service_tier === "default";
  const pricingAttribution =
    modelIdentity === "exact_match" &&
    receipt.state === "valid" &&
    standardTier &&
    !receipt.hasCacheWrites &&
    receipt.counts.inputTokens <=
      (profile.model.pricing.standardInputUpTo ?? Infinity)
      ? "profile_rates"
      : "unresolved";
  if (usage && pricingAttribution === "profile_rates") {
    usage = {
      ...usage,
      estimatedMicroUsd: estimateOpenAiMicroUsd(
        profile.modelId,
        usage.inputTokens,
        usage.outputTokens,
        usage.cachedInputTokens,
      ),
    };
  }
  const accounting: OpenAiResponseAccounting = {
    ...(returnedModelId === undefined ? {} : { returnedModelId }),
    modelIdentity,
    usageReceipt: receipt.state,
    ...(receipt.state === "invalid" ? { usageFailure: receipt.reason } : {}),
    pricingAttribution,
  };
  // The pinned legacy workload can consume older responses without a model
  // field. This exception supplies neither identity verification nor pricing.
  const compatible =
    modelIdentity === "exact_match" ||
    (modelIdentity === "missing" && profile.modelId === legacyOpenAiModel);
  return {
    accounting,
    usage,
    providerCompleted: fields?.status === "completed",
    acceptsMetadata: compatible && receipt.state !== "invalid",
  };
}

export function openAiStructuredEnvelope(maxTextLength: number) {
  const message = z.object({
    type: z.literal("message"),
    role: z.literal("assistant"),
    status: z.literal("completed").optional(),
    phase: z.literal("final_answer").nullish(),
    content: z.tuple([
      z.object({
        type: z.literal("output_text"),
        text: z.string().min(1).max(maxTextLength),
      }),
    ]),
  });
  const reasoning = z.object({
    // Discard the rest of the item at the provider boundary.
    type: z.literal("reasoning"),
  });
  const envelope = z.object({
    status: z.literal("completed"),
    output: z.array(z.discriminatedUnion("type", [message, reasoning])),
  });

  return (payload: unknown, profile: Profile): string | undefined => {
    const output = envelope.safeParse(payload).data?.output;
    if (!output) return;
    if (profile.model.reasoning === null && output.length !== 1) return;
    const messages = output.filter((item) => item.type === "message");
    if (messages.length !== 1) return;
    return messages[0]?.content[0].text;
  };
}

export function openAiProfileRequestOptions(profile: Profile) {
  return profile.reasoningEffort === undefined
    ? {}
    : { reasoning: { effort: profile.reasoningEffort } };
}
