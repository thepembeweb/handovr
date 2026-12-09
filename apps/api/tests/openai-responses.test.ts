import {
  legacyArtifactProfile,
  legacyOpenAiModel,
  lunaDiscoveryProfile,
  resolveOpenAiProfile,
} from "@handovr/contracts";
import { describe, expect, it } from "vitest";
import { readOpenAiResponseAccounting } from "../src/discovery/openai-responses.js";

const luna = resolveOpenAiProfile("discovery", lunaDiscoveryProfile);
const legacy = resolveOpenAiProfile("artifact", legacyArtifactProfile);
const counts = { input_tokens: 100, output_tokens: 50 };
const read = (usage: unknown) =>
  readOpenAiResponseAccounting({ model: luna.modelId, usage }, luna, 2200);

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

describe("shared Responses model assessment", () => {
  it.each([legacy, luna])(
    "verifies exact $modelId and uses its prices",
    (profile) => {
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
      expect(result.usage?.estimatedMicroUsd).toBe(
        profile === legacy ? 120 : 35,
      );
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
