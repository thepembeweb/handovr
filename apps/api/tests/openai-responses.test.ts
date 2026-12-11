import {
  legacyArtifactProfile,
  legacyOpenAiModel,
  lunaArtifactProfile,
  lunaDiscoveryProfile,
  miniDiscoveryProfile,
  nanoDiscoveryProfile,
  resolveOpenAiProfile,
} from "@handovr/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  openAiPricingEvidenceSchema,
  readOpenAiResponseAccounting,
} from "../src/discovery/openai-responses.js";

const luna = resolveOpenAiProfile("discovery", lunaDiscoveryProfile);
const nano = resolveOpenAiProfile("discovery", nanoDiscoveryProfile);
const legacy = resolveOpenAiProfile("artifact", legacyArtifactProfile);
const counts = { input_tokens: 100, output_tokens: 50 };
const read = (usage: unknown) =>
  readOpenAiResponseAccounting({ model: luna.modelId, usage }, luna, 2200);

describe("release pilot receipts", () => {
  const discovery = resolveOpenAiProfile("discovery", miniDiscoveryProfile);
  const artifact = resolveOpenAiProfile("artifact", lunaArtifactProfile);
  const complete = {
    ...counts,
    total_tokens: 150,
    input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 },
    output_tokens_details: { reasoning_tokens: 0 },
  };

  it.each([
    [discovery, 2200, 300],
    [artifact, 8000, 35],
  ] as const)(
    "prices a complete Standard receipt for $id",
    (profile, outputLimit, estimate) => {
      const result = readOpenAiResponseAccounting(
        { model: profile.modelId, service_tier: "default", usage: complete },
        profile,
        outputLimit,
      );
      expect(result).toMatchObject({
        acceptsMetadata: true,
        accounting: {
          modelIdentity: "exact_match",
          pricingAttribution: "profile_rates",
        },
        usage: { estimatedMicroUsd: estimate },
      });
    },
  );

  it.each([
    ["no reported tier", discovery, { service_tier: undefined }],
    ["a non-Standard tier", artifact, { service_tier: "flex" }],
    ["an absent receipt", discovery, { usage: undefined }],
    ["an incomplete receipt", artifact, { usage: counts }],
    ["a different model", discovery, { model: luna.modelId }],
    [
      "an oversized discovery input",
      discovery,
      {
        usage: { ...complete, input_tokens: 5001, total_tokens: 5051 },
      },
    ],
    [
      "an oversized artifact input",
      artifact,
      {
        usage: { ...complete, input_tokens: 110001, total_tokens: 110051 },
      },
    ],
    [
      "an unverified cache write",
      artifact,
      {
        usage: { ...complete, input_tokens_details: { cached_tokens: 0 } },
      },
    ],
    [
      "a positive cache write",
      artifact,
      {
        usage: {
          ...complete,
          input_tokens_details: { cached_tokens: 0, cache_write_tokens: 1 },
        },
      },
    ],
    [
      "a positive cache read in the cache-free slot",
      artifact,
      {
        usage: {
          ...complete,
          input_tokens_details: { cached_tokens: 1, cache_write_tokens: 0 },
        },
      },
    ],
  ] as const)(
    "rejects %s without assigning a price",
    (_label, profile, overrides) => {
      const result = readOpenAiResponseAccounting(
        {
          model: profile.modelId,
          service_tier: "default",
          usage: complete,
          ...overrides,
        },
        profile,
        8000,
      );
      expect(result).toMatchObject({
        acceptsMetadata: false,
        accounting: { pricingAttribution: "unresolved" },
      });
      expect(result.usage?.estimatedMicroUsd).toBeUndefined();
    },
  );
});

describe("operator Responses pricing evidence", () => {
  function inspect(fields: Record<string, unknown>) {
    const payload = { model: luna.modelId, usage: counts, ...fields };
    let evidence: unknown;
    const observed = readOpenAiResponseAccounting(
      payload,
      luna,
      2200,
      (item) => {
        evidence = item;
      },
    );
    expect(observed).toEqual(readOpenAiResponseAccounting(payload, luna, 2200));
    return {
      ...observed,
      evidence: openAiPricingEvidenceSchema.parse(evidence),
    };
  }

  it.each([
    [
      undefined,
      false,
      null,
      "missing",
      "assumed_default_rates",
      ["assumed_default_rates", "service_tier_missing"],
    ],
    [
      null,
      true,
      null,
      "null",
      "assumed_default_rates",
      ["assumed_default_rates", "service_tier_null"],
    ],
    [
      "default",
      true,
      "default",
      "reported_compatible",
      "reported_compatible_rates",
      ["reported_compatible_profile_rates"],
    ],
  ])(
    "keeps the existing Standard profile policy for service tier %s",
    (tier, present, reported, serviceTierEvidence, confidence, reasons) => {
      const result = inspect(tier === undefined ? {} : { service_tier: tier });
      expect(result.evidence).toEqual({
        attribution: "profile_rates",
        confidence,
        reasons,
        serviceTierFieldPresent: present,
        reportedServiceTier: reported,
        serviceTierEvidence,
        cacheWriteTokens: null,
        cacheWriteLifetimes: null,
        pricingBand: "profile_range",
      });
      expect(result.usage?.estimatedMicroUsd).toBe(35);
    },
  );

  it.each([
    [{ model: undefined }, "identity_unverified"],
    [{ model: legacyOpenAiModel }, "identity_unverified"],
    [{ usage: undefined }, "usage_absent"],
    [{ usage: { ...counts, output_tokens: -1 } }, "usage_invalid"],
    [{ service_tier: "auto" }, "service_tier_unverified"],
    [{ service_tier: "flex" }, "service_tier_not_supported"],
    [
      { usage: { ...counts, input_tokens: 272_001 } },
      "context_pricing_range_exceeded",
    ],
  ] as const)("reports the exact blocker for %o", (fields, reason) => {
    const result = inspect({ service_tier: "default", ...fields });
    expect(result.evidence.reasons).toEqual([reason]);
    expect(result.evidence.confidence).toBe("unresolved");
    expect(result.evidence.attribution).toBe("unresolved");
    expect(result.usage?.estimatedMicroUsd).toBeUndefined();
  });

  it("reports verified cache-write counts and lifetimes without a price", () => {
    const result = inspect({
      service_tier: "default",
      usage: {
        ...counts,
        input_tokens_details: {
          cached_tokens: 5,
          cache_write_tokens: 10,
          cache_write_tokens_details: { ttl_30m_tokens: 3, ttl_12h_tokens: 7 },
        },
        output_tokens_details: { reasoning_tokens: 8 },
      },
    });
    expect(result.evidence).toMatchObject({
      reasons: ["cache_write_pricing_unresolved"],
      cacheWriteTokens: 10,
      cacheWriteLifetimes: { minutes30: 3, hours12: 7 },
      pricingBand: "profile_range",
    });
    expect(result.usage).toEqual({
      inputTokens: 100,
      outputTokens: 50,
      cachedInputTokens: 5,
      reasoningTokens: 8,
    });
  });

  it("keeps all applicable conditions and never copies unrestricted metadata", () => {
    const result = inspect({
      model: "custom-model-marker",
      service_tier: "private-tier-marker",
      usage: {
        input_tokens: 272_001,
        output_tokens: 50,
        input_tokens_details: { cached_tokens: 5, cache_write_tokens: 10 },
        billing_key: "private-billing-marker",
      },
    });
    expect(result.evidence).toMatchObject({
      reasons: [
        "identity_unverified",
        "service_tier_unrecognized",
        "cache_write_pricing_unresolved",
        "context_pricing_range_exceeded",
      ],
      reportedServiceTier: "unrecognized",
      cacheWriteTokens: 10,
      cacheWriteLifetimes: null,
      pricingBand: "above_profile_range",
    });
    expect(JSON.stringify(result)).not.toMatch(/private-|custom-model-marker/u);
    expect(result.usage?.estimatedMicroUsd).toBeUndefined();
  });

  it.each(["unknown-tier-marker", "x".repeat(400), { unsafe: "sensitive" }, 5])(
    "redacts unknown or malformed tier metadata without losing valid token counts",
    (service_tier) => {
      const result = inspect({ service_tier });
      expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 50 });
      expect(result.evidence).toMatchObject({
        confidence: "unresolved",
        reportedServiceTier: "unrecognized",
        serviceTierFieldPresent: true,
        serviceTierEvidence: "unrecognized",
        reasons: ["service_tier_unrecognized"],
      });
      expect(JSON.stringify(result)).not.toMatch(
        /unknown-tier-marker|xxxxx|sensitive/u,
      );
    },
  );

  it.each([
    ["auto", "reported_unverified"],
    ...["flex", "scale", "priority", "fast", "ultrafast"].map((tier) => [
      tier,
      "reported_unsupported",
    ]),
  ])(
    "distinguishes provider-reported %s and preserves valid usage",
    (tier, serviceTierEvidence) => {
      const result = inspect({ service_tier: tier });
      expect(result.evidence).toMatchObject({
        serviceTierEvidence,
        reportedServiceTier: tier,
        confidence: "unresolved",
        attribution: "unresolved",
      });
      expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 50 });
    },
  );

  it("preserves missing-tier evidence alongside all blockers and does not price them", () => {
    const result = inspect({
      model: legacyOpenAiModel,
      usage: {
        input_tokens: 272_001,
        output_tokens: 50,
        input_tokens_details: { cached_tokens: 0, cache_write_tokens: 1 },
      },
    });
    expect(result.evidence).toMatchObject({
      serviceTierEvidence: "missing",
      confidence: "unresolved",
      reasons: [
        "identity_unverified",
        "service_tier_missing",
        "cache_write_pricing_unresolved",
        "context_pricing_range_exceeded",
      ],
    });
    expect(result.usage).toEqual({
      inputTokens: 272_001,
      outputTokens: 50,
      cachedInputTokens: 0,
    });
  });

  it("rejects serialized claims of reported compatible rates without reported tier evidence", () => {
    const { evidence } = inspect({});
    expect(
      openAiPricingEvidenceSchema.safeParse({
        ...evidence,
        confidence: "reported_compatible_rates",
        reasons: ["reported_compatible_profile_rates"],
      }).success,
    ).toBe(false);
  });

  it("keeps the durable artifact accounting and usage shape when an observer is attached", () => {
    const fields = {
      model: legacy.modelId,
      usage: { ...counts, input_tokens_details: { cached_tokens: 20 } },
    };
    expect(
      readOpenAiResponseAccounting(fields, legacy, 2200, () => {}),
    ).toEqual(readOpenAiResponseAccounting(fields, legacy, 2200));
  });
});

describe("shared Responses usage receipt", () => {
  it.each([undefined, null])("treats %s as an absent receipt", (usage) => {
    expect(read(usage)).toMatchObject({
      acceptsMetadata: true,
      accounting: { usageReceipt: "absent", pricingAttribution: "unresolved" },
      usage: undefined,
    });
  });

  it.each([
    ["negative input", { ...counts, input_tokens: -1 }, "invalid_token_count"],
    [
      "negative output",
      { ...counts, output_tokens: -1 },
      "invalid_token_count",
    ],
    [
      "fractional input",
      { ...counts, input_tokens: 0.5 },
      "invalid_token_count",
    ],
    [
      "fractional output",
      { ...counts, output_tokens: 0.5 },
      "invalid_token_count",
    ],
    [
      "unsafe input",
      { ...counts, input_tokens: Number.MAX_SAFE_INTEGER + 1 },
      "invalid_token_count",
    ],
    [
      "unsafe output",
      { ...counts, output_tokens: Number.MAX_SAFE_INTEGER + 1 },
      "invalid_token_count",
    ],
    [
      "numeric string",
      { ...counts, input_tokens: "100" },
      "invalid_token_count",
    ],
    [
      "nonfinite number",
      { ...counts, input_tokens: Infinity },
      "invalid_token_count",
    ],
    ["wrong value type", [counts], "invalid_structure"],
    [
      "malformed details",
      { ...counts, input_tokens_details: [] },
      "invalid_structure",
    ],
    [
      "null details",
      { ...counts, output_tokens_details: null },
      "invalid_structure",
    ],
    [
      "malformed nested count",
      { ...counts, output_tokens_details: { reasoning_tokens: "fixture" } },
      "invalid_token_count",
    ],
    [
      "excess cache hits",
      { ...counts, input_tokens_details: { cached_tokens: 101 } },
      "cached_input_exceeds_total",
    ],
    [
      "excess reasoning",
      { ...counts, output_tokens_details: { reasoning_tokens: 51 } },
      "reasoning_exceeds_output",
    ],
    [
      "excess output",
      { ...counts, output_tokens: 2201 },
      "output_limit_exceeded",
    ],
    [
      "excess context",
      { ...counts, input_tokens: 1_050_000 },
      "context_limit_exceeded",
    ],
    [
      "inconsistent total",
      { ...counts, total_tokens: 149 },
      "inconsistent_total",
    ],
  ] as const)("rejects %s", (_label, usage, usageFailure) => {
    expect(read(usage)).toMatchObject({
      acceptsMetadata: false,
      usage: undefined,
      accounting: {
        usageReceipt: "invalid",
        usageFailure,
        pricingAttribution: "unresolved",
      },
    });
  });

  it("retains zero cached tokens and validates the documented total", () => {
    expect(
      read({
        ...counts,
        total_tokens: 150,
        input_tokens_details: { cached_tokens: 0 },
      }),
    ).toMatchObject({
      acceptsMetadata: true,
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        cachedInputTokens: 0,
        estimatedMicroUsd: 35,
      },
      accounting: {
        usageReceipt: "valid",
        pricingAttribution: "profile_rates",
      },
    });
  });

  it("keeps a documented cache-write receipt without assigning short-context prices", () => {
    const result = read({
      ...counts,
      input_tokens_details: {
        cached_tokens: 10,
        cache_write_tokens: 5,
        cache_write_tokens_details: { ttl_30m_tokens: 5, ttl_12h_tokens: 0 },
      },
    });
    expect(result.usage).toEqual({
      inputTokens: 100,
      outputTokens: 50,
      cachedInputTokens: 10,
    });
    expect(result.accounting).toMatchObject({
      usageReceipt: "valid",
      pricingAttribution: "unresolved",
    });
  });

  it.each([
    { service_tier: "priority", usage: counts },
    { service_tier: "default", usage: { ...counts, input_tokens: 272_001 } },
  ])(
    "preserves token counts when an exact model has unpriced terms",
    (fields) => {
      const result = readOpenAiResponseAccounting(
        { model: luna.modelId, ...fields },
        luna,
        2200,
      );
      expect(result.acceptsMetadata).toBe(true);
      expect(result.usage?.estimatedMicroUsd).toBeUndefined();
      expect(result.accounting).toMatchObject({
        modelIdentity: "exact_match",
        pricingAttribution: "unresolved",
      });
    },
  );
});

describe("Nano Responses accounting", () => {
  const usage = {
    ...counts,
    total_tokens: 150,
    input_tokens_details: { cached_tokens: 20 },
    output_tokens_details: { reasoning_tokens: 12 },
  };

  it.each([
    ["default", "reported_compatible_rates"],
    [undefined, "assumed_default_rates"],
    [null, "assumed_default_rates"],
  ])(
    "prices cached input once and reasoning within output for tier %s",
    (service_tier, confidence) => {
      const observe = vi.fn();
      const result = readOpenAiResponseAccounting(
        { model: nano.modelId, service_tier, usage },
        nano,
        2200,
        observe,
      );
      expect(observe).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ confidence }),
      );
      expect(result).toMatchObject({
        acceptsMetadata: true,
        accounting: {
          returnedModelId: nano.modelId,
          modelIdentity: "exact_match",
          usageReceipt: "valid",
          pricingAttribution: "profile_rates",
        },
        usage: {
          inputTokens: 100,
          outputTokens: 50,
          cachedInputTokens: 20,
          reasoningTokens: 12,
          estimatedMicroUsd: 78.9,
        },
      });
    },
  );

  it("keeps valid Nano screen counts but suppresses pricing when cache-write evidence is missing", () => {
    const observe = vi.fn();
    const result = readOpenAiResponseAccounting(
      {
        model: nano.modelId,
        status: "completed",
        service_tier: "default",
        usage,
      },
      nano,
      2200,
      observe,
      true,
    );
    expect(result).toMatchObject({
      acceptsMetadata: true,
      accounting: { usageReceipt: "valid", pricingAttribution: "unresolved" },
    });
    expect(result.usage).toEqual({
      inputTokens: 100,
      outputTokens: 50,
      cachedInputTokens: 20,
      reasoningTokens: 12,
    });
    expect(observe).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        confidence: "unresolved",
        cacheWriteTokens: null,
        reasons: ["cache_write_evidence_missing"],
      }),
    );
  });

  it.each([
    { service_tier: "flex" },
    { service_tier: "priority" },
    { service_tier: "auto" },
    {
      usage: {
        ...usage,
        input_tokens_details: { cached_tokens: 20, cache_write_tokens: 1 },
      },
    },
  ])("retains validated counts without a price for %o", (fields) => {
    const result = readOpenAiResponseAccounting(
      { model: nano.modelId, service_tier: "default", usage, ...fields },
      nano,
      2200,
    );
    expect(result.accounting.pricingAttribution).toBe("unresolved");
    expect(result.usage).toEqual({
      inputTokens: 100,
      outputTokens: 50,
      cachedInputTokens: 20,
      reasoningTokens: 12,
    });
  });

  it.each([
    [{ ...usage, input_tokens: -1 }, "invalid_token_count"],
    [{ ...usage, total_tokens: 149 }, "inconsistent_total"],
    [{ input_tokens: 399_951, output_tokens: 50 }, "context_limit_exceeded"],
    [{ ...counts, output_tokens: 2201 }, "output_limit_exceeded"],
  ] as const)(
    "rejects the invalid Nano receipt %o",
    (receipt, usageFailure) => {
      expect(
        readOpenAiResponseAccounting(
          { model: nano.modelId, usage: receipt },
          nano,
          2200,
        ),
      ).toMatchObject({
        acceptsMetadata: false,
        usage: undefined,
        accounting: {
          usageReceipt: "invalid",
          pricingAttribution: "unresolved",
          usageFailure,
        },
      });
    },
  );

  it("accepts the Nano context and application output limits at their boundaries", () => {
    expect(
      readOpenAiResponseAccounting(
        {
          model: nano.modelId,
          usage: {
            input_tokens: 397_800,
            output_tokens: 2200,
            total_tokens: 400_000,
          },
        },
        nano,
        2200,
      ),
    ).toMatchObject({
      acceptsMetadata: true,
      accounting: { usageReceipt: "valid" },
    });
  });
});

describe("shared Responses model assessment", () => {
  it.each([
    { profile: legacy, expected: 120 },
    { profile: luna, expected: 35 },
    { profile: nano, expected: 82.5 },
  ])(
    "verifies exact $profile.modelId and uses its prices",
    ({ profile, expected }) => {
      const result = readOpenAiResponseAccounting(
        { model: profile.modelId, usage: counts },
        profile,
        2200,
      );
      expect(result.accounting).toMatchObject({
        returnedModelId: profile.modelId,
        modelIdentity: "exact_match",
        pricingAttribution: "profile_rates",
      });
      expect(result.usage?.estimatedMicroUsd).toBe(expected);
      expect(result.acceptsMetadata).toBe(true);
    },
  );

  it.each([
    ["missing", undefined, "missing", undefined],
    ["empty", "", "invalid", undefined],
    ["too long", "x".repeat(121), "invalid", undefined],
    ["non-string", ["gpt-6-luna"], "invalid", undefined],
    ["null", null, "invalid", undefined],
    ["control character", "gpt-6-luna\u0000", "invalid", undefined],
    ["newline", "gpt-6-luna\n", "invalid", undefined],
    ["URL", "https://example.invalid/provider-metadata", "invalid", undefined],
    ["unknown", "unknown-provider-model", "mismatch", undefined],
    ["unapproved snapshot", "gpt-6-luna-2026-12-01", "mismatch", undefined],
    [
      "incompatible pinned model",
      legacyOpenAiModel,
      "mismatch",
      legacyOpenAiModel,
    ],
  ] as const)(
    "rejects %s identity and preserves counts without a price",
    (_label, model, modelIdentity, returnedModelId) => {
      const result = readOpenAiResponseAccounting(
        { model, usage: counts },
        luna,
        2200,
      );
      expect(result.acceptsMetadata).toBe(false);
      expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 50 });
      expect(result.accounting.modelIdentity).toBe(modelIdentity);
      expect(result.accounting.returnedModelId).toBe(returnedModelId);
      expect(result.accounting.pricingAttribution).toBe("unresolved");
    },
  );

  it("permits the pinned legacy missing-field exception without inventing identity or cost", () => {
    const result = readOpenAiResponseAccounting(
      { usage: counts },
      legacy,
      8000,
    );
    expect(result.acceptsMetadata).toBe(true);
    expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 50 });
    expect(result.accounting).toEqual({
      modelIdentity: "missing",
      usageReceipt: "valid",
      pricingAttribution: "unresolved",
    });
  });
});
