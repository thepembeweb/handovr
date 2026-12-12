import {
  estimateOpenAiMicroUsd,
  legacyOpenAiModel,
  openAiModelIdSchema,
  type OpenAiProfileId,
  type OpenAiResponseAccounting,
  type resolveOpenAiProfile,
} from "@handovr/contracts";
import type { DiscoveryUsage } from "@handovr/discovery/runtime";
import { z } from "zod";

import {
  releaseModelPilot,
  releaseModelPilotSlot,
} from "./release-model-pilot.js";

export function resolveOpenAiTransport(
  profileId: OpenAiProfileId,
  transport: typeof fetch | undefined,
): typeof fetch {
  if (
    releaseModelPilotSlot(profileId) &&
    (transport === undefined || transport === globalThis.fetch)
  ) {
    throw new Error("OpenAI profile " + profileId + " is offline-only");
  }
  return transport ?? globalThis.fetch;
}

type Profile = ReturnType<typeof resolveOpenAiProfile>;
const count = z.number().int().nonnegative().safe();
const cacheWriteDetailsSchema = z.object({
  ttl_12h_tokens: count,
  ttl_30m_tokens: count,
});
const usageSchema = z.object({
  input_tokens: count,
  output_tokens: count,
  total_tokens: count.optional(),
  input_tokens_details: z
    .object({
      cached_tokens: count,
      cache_write_tokens: count.optional(),
      cache_write_tokens_details: cacheWriteDetailsSchema.optional(),
    })
    .optional(),
  output_tokens_details: z.object({ reasoning_tokens: count }).optional(),
});
// Restricted evaluations require a complete, understood receipt before attributing spend.
const screeningUsageSchema = usageSchema
  .extend({
    input_tokens_details: usageSchema.shape.input_tokens_details
      .unwrap()
      .extend({
        cache_write_tokens_details: cacheWriteDetailsSchema.strict().optional(),
      })
      .strict(),
    output_tokens_details: usageSchema.shape.output_tokens_details
      .unwrap()
      .strict(),
    total_tokens: count,
  })
  .strict();
const serviceTierSchema = z.enum([
  "auto",
  "default",
  "flex",
  "scale",
  "priority",
  "fast",
  "ultrafast",
]);
const reportedTierSchema = serviceTierSchema
  .or(z.literal("unrecognized"))
  .nullable();
const tierEvidenceSchema = z.enum([
  "reported_compatible",
  "missing",
  "null",
  "reported_unverified",
  "reported_unsupported",
  "unrecognized",
]);
const pricingConfidenceSchema = z.enum([
  "reported_compatible_rates",
  "assumed_default_rates",
  "unresolved",
]);

function classifyTier(
  reported: z.infer<typeof reportedTierSchema>,
  present: boolean,
) {
  if (reported === null) return present ? "null" : "missing";
  if (reported === "default") return "reported_compatible";
  if (reported === "auto") return "reported_unverified";
  if (reported === "unrecognized") return "unrecognized";
  return "reported_unsupported";
}

function pricingConfidence(
  attribution: OpenAiResponseAccounting["pricingAttribution"],
  tier: z.infer<typeof tierEvidenceSchema>,
) {
  if (attribution === "unresolved") return "unresolved";
  if (tier === "reported_compatible") return "reported_compatible_rates";
  if (tier === "missing" || tier === "null") return "assumed_default_rates";
  return "unresolved";
}

const tierReasons = {
  missing: "service_tier_missing",
  null: "service_tier_null",
  reported_unverified: "service_tier_unverified",
  reported_unsupported: "service_tier_not_supported",
  unrecognized: "service_tier_unrecognized",
} as const;
const pricingReasonSchema = z.enum([
  "reported_compatible_profile_rates",
  "assumed_default_rates",
  ...Object.values(tierReasons),
  "identity_unverified",
  "usage_absent",
  "usage_invalid",
  "cache_write_pricing_unresolved",
  "cache_write_evidence_missing",
  "context_pricing_range_exceeded",
]);
export const openAiPricingEvidenceSchema = z
  .object({
    attribution: z.enum(["profile_rates", "unresolved"]),
    confidence: pricingConfidenceSchema,
    reasons: z.array(pricingReasonSchema).min(1).max(6),
    serviceTierFieldPresent: z.boolean(),
    reportedServiceTier: reportedTierSchema,
    serviceTierEvidence: tierEvidenceSchema,
    cacheWriteTokens: count.nullable(),
    cacheWriteLifetimes: z
      .object({ minutes30: count, hours12: count })
      .strict()
      .nullable(),
    pricingBand: z.enum(["profile_range", "above_profile_range"]).nullable(),
  })
  .strict()
  .refine(
    (evidence) =>
      (evidence.serviceTierFieldPresent ||
        evidence.reportedServiceTier === null) &&
      evidence.serviceTierEvidence ===
        classifyTier(
          evidence.reportedServiceTier,
          evidence.serviceTierFieldPresent,
        ) &&
      evidence.confidence ===
        pricingConfidence(evidence.attribution, evidence.serviceTierEvidence) &&
      (evidence.confidence === "unresolved") ===
        (evidence.attribution === "unresolved") &&
      evidence.reasons.includes("reported_compatible_profile_rates") ===
        (evidence.confidence === "reported_compatible_rates") &&
      evidence.reasons.includes("assumed_default_rates") ===
        (evidence.confidence === "assumed_default_rates"),
  );
export type OpenAiPricingObserver = (
  evidence: z.infer<typeof openAiPricingEvidenceSchema>,
) => void;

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
  | {
      state: "valid";
      counts: DiscoveryUsage;
      cacheWrites: number | undefined;
      writeDetails: z.infer<typeof cacheWriteDetailsSchema> | undefined;
    };

function readUsage(
  raw: unknown,
  profile: Profile,
  outputCeiling: number,
  requireCompleteReceipt: boolean,
): UsageReceipt {
  if (raw == null) return { state: "absent" };
  const invalid = (reason: UsageFailure): UsageReceipt => ({
    state: "invalid",
    reason,
  });
  const parsed = (
    requireCompleteReceipt ? screeningUsageSchema : usageSchema
  ).safeParse(raw);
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
    cacheWrites:
      details?.cache_write_tokens === undefined && writeDetails === undefined
        ? undefined
        : cacheWrites,
    writeDetails,
  };
}

export function readOpenAiResponseAccounting(
  payload: unknown,
  profile: Profile,
  outputCeiling: number,
  observePricing?: OpenAiPricingObserver,
  requireCompleteReceipt = false,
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
  const pilotSlot = releaseModelPilotSlot(profile.id);
  const cacheFreeArtifact = pilotSlot === releaseModelPilot.artifact;
  const receipt = readUsage(
    fields?.usage,
    profile,
    Math.min(outputCeiling, pilotSlot?.outputTokenLimit ?? outputCeiling),
    requireCompleteReceipt || pilotSlot !== undefined,
  );
  let usage: DiscoveryUsage | undefined =
    receipt.state === "valid" ? receipt.counts : undefined;
  const rawTier = fields?.service_tier;
  const standardTier =
    rawTier === "default" || (pilotSlot === undefined && rawTier == null);
  const pricedReceipt = receipt.state === "valid" ? receipt : undefined;
  const hasCacheWrites = (pricedReceipt?.cacheWrites ?? 0) > 0;
  const missingCacheWriteEvidence =
    (requireCompleteReceipt || cacheFreeArtifact) &&
    pricedReceipt !== undefined &&
    pricedReceipt.cacheWrites === undefined;
  const unexpectedCacheRead =
    cacheFreeArtifact && (pricedReceipt?.counts.cachedInputTokens ?? 0) > 0;
  const inPricingRange =
    pricedReceipt !== undefined &&
    pricedReceipt.counts.inputTokens <=
      Math.min(
        profile.model.pricing.standardInputUpTo ?? Infinity,
        pilotSlot?.inputTokenLimit ?? Infinity,
      );
  const pricingAttribution =
    modelIdentity === "exact_match" &&
    standardTier &&
    !hasCacheWrites &&
    !missingCacheWriteEvidence &&
    !unexpectedCacheRead &&
    inPricingRange
      ? "profile_rates"
      : "unresolved";
  if (observePricing) {
    const reportedServiceTier =
      rawTier == null
        ? null
        : (serviceTierSchema.safeParse(rawTier).data ?? "unrecognized");
    const serviceTierFieldPresent = rawTier !== undefined;
    const serviceTierEvidence = classifyTier(
      reportedServiceTier,
      serviceTierFieldPresent,
    );
    const confidence = pricingConfidence(
      pricingAttribution,
      serviceTierEvidence,
    );
    const reasons: z.infer<typeof pricingReasonSchema>[] = [];
    if (confidence === "reported_compatible_rates")
      reasons.push("reported_compatible_profile_rates");
    if (confidence === "assumed_default_rates")
      reasons.push("assumed_default_rates");
    if (modelIdentity !== "exact_match") reasons.push("identity_unverified");
    if (receipt.state === "absent") reasons.push("usage_absent");
    if (receipt.state === "invalid") reasons.push("usage_invalid");
    if (serviceTierEvidence !== "reported_compatible")
      reasons.push(tierReasons[serviceTierEvidence]);
    if (hasCacheWrites) reasons.push("cache_write_pricing_unresolved");
    if (missingCacheWriteEvidence) reasons.push("cache_write_evidence_missing");
    if (pricedReceipt && !inPricingRange)
      reasons.push("context_pricing_range_exceeded");
    const writes = pricedReceipt?.writeDetails;
    try {
      observePricing({
        attribution: pricingAttribution,
        confidence,
        reasons,
        serviceTierFieldPresent,
        reportedServiceTier,
        serviceTierEvidence,
        cacheWriteTokens: pricedReceipt?.cacheWrites ?? null,
        cacheWriteLifetimes: writes
          ? { minutes30: writes.ttl_30m_tokens, hours12: writes.ttl_12h_tokens }
          : null,
        pricingBand: pricedReceipt
          ? inPricingRange
            ? "profile_range"
            : "above_profile_range"
          : null,
      });
    } catch {
      // Accounting does not depend on optional diagnostic observations.
    }
  }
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
    acceptsMetadata:
      compatible &&
      receipt.state !== "invalid" &&
      (pilotSlot === undefined || pricingAttribution === "profile_rates"),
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
  const pilotSlot = releaseModelPilotSlot(profile.id);
  return {
    ...(profile.reasoningEffort === undefined
      ? {}
      : { reasoning: { effort: profile.reasoningEffort } }),
    ...(pilotSlot === undefined ? {} : { service_tier: "default" as const }),
    ...(pilotSlot === releaseModelPilot.artifact
      ? { prompt_cache_options: { mode: "explicit" as const } }
      : {}),
  };
}
