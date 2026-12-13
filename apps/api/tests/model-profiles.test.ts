import {
  estimateOpenAiMicroUsd,
  legacyArtifactProfile,
  legacyDiscoveryProfile,
  legacyOpenAiModel,
  lunaArtifactProfile,
  lunaDiscoveryProfile,
  miniDiscoveryProfile,
  miniOpenAiModel,
  nanoDiscoveryProfile,
  nanoOpenAiModel,
  openAiModelIdSchema,
  openAiReleaseReadiness,
  resolveOpenAiProfile,
} from "@handovr/contracts";
import { describe, expect, it, vi } from "vitest";
import { loadEnvironment } from "../src/config.js";
import { openAiArtifactModel } from "../src/discovery/artifact-model-adapter.js";
import { openAiDiscoveryModel } from "../src/discovery/model-adapter.js";
import { runDiscoveryDiagnostic } from "../src/discovery/diagnostic.js";
import { generationTraceSchema } from "../src/discovery/generation-trace.js";
import { readOpenAiResponseAccounting } from "../src/discovery/openai-responses.js";
import {
  openAiDeploymentSchema,
  voiceSettingsSchema,
} from "../src/voice/settings.js";
import { config } from "./voice-fixtures.js";

describe("allowlisted OpenAI profiles", () => {
  it("registers the pinned Mini as discovery-only and evaluation-only", () => {
    const profile = resolveOpenAiProfile("discovery", miniDiscoveryProfile);
    expect(profile).toMatchObject({
      modelId: miniOpenAiModel,
      workload: "discovery",
      acceptance: "evaluation_only",
      reasoningEffort: "none",
      model: {
        snapshot: miniOpenAiModel,
        pricing: {
          uncachedInputPerMillion: 0.75,
          cachedInputPerMillion: 0.075,
          outputPerMillion: 4.5,
        },
      },
    });
    expect(openAiModelIdSchema.safeParse("gpt-5.4-mini").success).toBe(false);
    expect(() =>
      resolveOpenAiProfile("artifact", miniDiscoveryProfile),
    ).toThrow();
    expect(
      openAiReleaseReadiness(profile, {
        today: "2026-12-12",
        supportThrough: "2027-02-17",
        verifiedSince: "2026-12-12",
      }),
    ).toMatchObject({ ready: false, conflictsWithHorizon: false });
  });

  it("resolves both workloads with one set of verified model prices", () => {
    const discovery = resolveOpenAiProfile("discovery", lunaDiscoveryProfile);
    const artifact = resolveOpenAiProfile("artifact", lunaArtifactProfile);
    expect(discovery.model).toEqual(artifact.model);
    expect(discovery).toMatchObject({
      modelId: "gpt-6-luna",
      version: 1,
      acceptance: "evaluation_only",
      reasoningEffort: "none",
      model: { snapshot: null },
    });
    expect(artifact.workload).toBe("artifact");
  });

  it("pins the official Nano snapshot for discovery evaluation only", () => {
    const profile = resolveOpenAiProfile("discovery", nanoDiscoveryProfile);
    expect(profile).toMatchObject({
      id: "openai-5.4-nano-discovery-v1",
      version: 1,
      workload: "discovery",
      modelId: "gpt-5.4-nano-2026-03-17",
      acceptance: "evaluation_only",
      reasoningEffort: "none",
      model: {
        provider: "openai",
        snapshot: "gpt-5.4-nano-2026-03-17",
        responsesApi: true,
        strictStructuredOutputs: true,
        contextTokens: 400_000,
        outputTokens: 128_000,
        reasoning: {
          efforts: ["none", "low", "medium", "high", "xhigh"],
          default: "none",
        },
        lifecycle: {
          status: "deprecated",
          verifiedOn: "2026-12-11",
          shutdownDate: "2027-04-01",
        },
        pricing: {
          currency: "USD",
          verifiedOn: "2026-12-11",
          uncachedInputPerMillion: 0.2,
          cachedInputPerMillion: 0.02,
          outputPerMillion: 1.25,
        },
      },
    });
    expect(openAiModelIdSchema.safeParse("gpt-5.4-nano").success).toBe(false);
    expect(() =>
      resolveOpenAiProfile("artifact", nanoDiscoveryProfile),
    ).toThrow();
  });

  it.each(["gpt-6-luna", nanoOpenAiModel, lunaArtifactProfile, "unlisted"])(
    "rejects a discovery selection of %s",
    (profile) => {
      expect(() => resolveOpenAiProfile("discovery", profile)).toThrow();
      expect(
        openAiDeploymentSchema.safeParse({
          OPENAI_DISCOVERY_PROFILE: profile,
          VOICE_DISCOVERY_MODE: "durable",
        }).success,
      ).toBe(false);
    },
  );

  it("keeps existing M1 and explicit legacy settings compatible", () => {
    expect(openAiDeploymentSchema.parse({}).VOICE_DISCOVERY_MODE).toBe("m1");
    expect(
      voiceSettingsSchema.safeParse({
        ...config,
        OPENAI_MODEL: legacyOpenAiModel,
        OPENAI_DISCOVERY_PROFILE: legacyDiscoveryProfile,
        OPENAI_ARTIFACT_PROFILE: legacyArtifactProfile,
      }).success,
    ).toBe(true);
    expect(
      resolveOpenAiProfile("discovery", legacyDiscoveryProfile).modelId,
    ).toBe(legacyOpenAiModel);
  });

  it("keeps local Nano configuration and rejects it for production voice", () => {
    const env = Object.fromEntries(
      Object.entries({
        ...config,
        OPENAI_MODEL: undefined,
        VOICE_ENABLED: "true",
        VOICE_DISCOVERY_MODE: "durable",
        OPENAI_DISCOVERY_PROFILE: nanoDiscoveryProfile,
        OPENAI_ARTIFACT_PROFILE: legacyArtifactProfile,
        DATABASE_URL:
          "postgres://example-pooler.region.neon.tech/fixture?sslmode=verify-full",
      }).map(([key, value]) => [
        key,
        value === undefined ? value : String(value),
      ]),
    );
    const loaded = loadEnvironment({ ...env, VERCEL: "0" });
    expect(loaded.voice).toMatchObject({
      OPENAI_DISCOVERY_PROFILE: nanoDiscoveryProfile,
      OPENAI_ARTIFACT_PROFILE: legacyArtifactProfile,
      OPENAI_TIMEOUT_MS: 6500,
    });
    for (const production of [{ VERCEL: "1" }, { NODE_ENV: "production" }]) {
      expect(() => loadEnvironment({ ...env, ...production })).toThrow(
        "OpenAI profile " + nanoDiscoveryProfile + " is evaluation-only",
      );
    }
    for (const VERCEL of ["0", "1"]) {
      const defaults = loadEnvironment({
        ...env,
        VERCEL,
        OPENAI_DISCOVERY_PROFILE: undefined,
        OPENAI_ARTIFACT_PROFILE: undefined,
      });
      expect(defaults.voice?.OPENAI_DISCOVERY_PROFILE).toBeUndefined();
      expect(defaults.voice?.OPENAI_ARTIFACT_PROFILE).toBeUndefined();
    }
    for (const overrides of [
      { OPENAI_ARTIFACT_PROFILE: nanoDiscoveryProfile },
      { VOICE_DISCOVERY_MODE: "m1" },
      { OPENAI_MODEL: legacyOpenAiModel },
      { OPENAI_MODEL: nanoOpenAiModel, OPENAI_DISCOVERY_PROFILE: undefined },
    ]) {
      expect(
        openAiDeploymentSchema.safeParse({ ...env, ...overrides }).success,
      ).toBe(false);
    }
    expect(
      resolveOpenAiProfile("artifact", legacyArtifactProfile).modelId,
    ).toBe(legacyOpenAiModel);
  });

  it("allows separate durable profiles and rejects mixed legacy and replacement configuration", () => {
    const env = {
      ...config,
      OPENAI_MODEL: undefined,
      VOICE_DISCOVERY_MODE: "durable",
      OPENAI_DISCOVERY_PROFILE: lunaDiscoveryProfile,
      OPENAI_ARTIFACT_PROFILE: legacyArtifactProfile,
    };
    expect(voiceSettingsSchema.safeParse(env).success).toBe(true);
    expect(
      voiceSettingsSchema.safeParse({ ...env, OPENAI_MODEL: legacyOpenAiModel })
        .success,
    ).toBe(false);
    expect(
      voiceSettingsSchema.safeParse({ ...env, VOICE_DISCOVERY_MODE: "m1" })
        .success,
    ).toBe(false);
    expect(
      voiceSettingsSchema.safeParse({
        ...env,
        OPENAI_ARTIFACT_PROFILE: lunaDiscoveryProfile,
      }).success,
    ).toBe(false);
  });
});

describe("offline-only release pilot profiles", () => {
  it.each([
    [miniDiscoveryProfile, "OPENAI_DISCOVERY_PROFILE", openAiDiscoveryModel],
    [lunaArtifactProfile, "OPENAI_ARTIFACT_PROFILE", openAiArtifactModel],
  ] as const)(
    "blocks native transport for %s",
    (profile, selector, makeModel) => {
      const nativeFetch = vi.fn(() => {
        throw new Error("Native transport called during offline test");
      });
      vi.stubGlobal("fetch", nativeFetch);
      try {
        const settings = { apiKey: "synthetic", profile };
        expect(() => makeModel(settings)).toThrow(/offline-only/);
        expect(() => makeModel(settings, globalThis.fetch)).toThrow(
          /offline-only/,
        );
        expect(nativeFetch).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
      }

      const candidate = {
        ...config,
        OPENAI_MODEL: undefined,
        VOICE_DISCOVERY_MODE: "durable",
        ARTIFACT_GENERATION_ENABLED: "true",
        [selector]: profile,
      };
      expect(openAiDeploymentSchema.safeParse(candidate).success).toBe(true);
      const env = {
        ...Object.fromEntries(
          Object.entries(candidate).map(([key, value]) => [
            key,
            value === undefined ? value : String(value),
          ]),
        ),
        DATABASE_URL:
          "postgres://example-pooler.region.neon.tech/fixture?sslmode=verify-full",
        VOICE_ENABLED: "true",
      };
      for (const VERCEL of ["0", "1"]) {
        expect(() => loadEnvironment({ ...env, VERCEL })).toThrow(
          "OpenAI profile " + profile + " is offline-only",
        );
      }
    },
  );
});

describe("offline release readiness", () => {
  const dates = {
    today: "2026-12-09",
    supportThrough: "2027-02-17",
    verifiedSince: "2026-12-09",
  };
  const legacy = resolveOpenAiProfile("discovery", legacyDiscoveryProfile);
  const candidate = resolveOpenAiProfile("discovery", lunaDiscoveryProfile);

  it("classifies the existing model as deprecated with a judging-period conflict", () => {
    expect(openAiReleaseReadiness(legacy, dates)).toMatchObject({
      availability: "deprecated",
      conflictsWithHorizon: true,
      acceptance: "legacy",
      ready: false,
    });
    expect(
      openAiReleaseReadiness({ ...legacy, acceptance: "approved" }, dates)
        .ready,
    ).toBe(false);
  });

  it("classifies the model as retired on its known shutdown date", () => {
    expect(
      openAiReleaseReadiness(legacy, { ...dates, today: "2027-01-14" }),
    ).toMatchObject({ availability: "retired", ready: false });
  });

  it("keeps active candidates out of release while acceptance is pending", () => {
    expect(openAiReleaseReadiness(candidate, dates)).toMatchObject({
      availability: "active",
      conflictsWithHorizon: false,
      acceptance: "evaluation_only",
      ready: false,
    });
  });

  it.each([
    ["discovery", legacyDiscoveryProfile, lunaDiscoveryProfile],
    ["artifact", legacyArtifactProfile, lunaArtifactProfile],
  ] as const)(
    "checks refreshed lifecycle evidence for %s",
    (workload, legacyId, candidateId) => {
      const refreshed = {
        ...dates,
        today: "2026-12-10",
        verifiedSince: "2026-12-10",
      };
      expect(
        openAiReleaseReadiness(
          resolveOpenAiProfile(workload, legacyId),
          refreshed,
        ),
      ).toMatchObject({
        lifecycleCurrent: true,
        conflictsWithHorizon: true,
        ready: false,
      });
      expect(
        openAiReleaseReadiness(
          resolveOpenAiProfile(workload, candidateId),
          refreshed,
        ),
      ).toMatchObject({
        lifecycleCurrent: true,
        availability: "active",
        acceptance: "evaluation_only",
        ready: false,
      });
    },
  );

  it("assesses Nano against the release horizon while keeping it evaluation-only", () => {
    const profile = resolveOpenAiProfile("discovery", nanoDiscoveryProfile);
    const current = {
      ...dates,
      today: "2026-12-11",
      verifiedSince: "2026-12-11",
    };
    expect(openAiReleaseReadiness(profile, current)).toEqual({
      availability: "deprecated",
      lifecycleCurrent: true,
      conflictsWithHorizon: false,
      acceptance: "evaluation_only",
      ready: false,
    });
    expect(
      openAiReleaseReadiness(profile, {
        ...current,
        today: "2026-12-12",
        verifiedSince: "2026-12-12",
      }),
    ).toMatchObject({ lifecycleCurrent: false, ready: false });
    expect(
      openAiReleaseReadiness(profile, {
        today: "2027-04-02",
        supportThrough: "2027-04-02",
        verifiedSince: "2026-12-11",
      }),
    ).toMatchObject({ availability: "retired", ready: false });
    for (const shutdownDate of ["2027-02-16", current.supportThrough]) {
      const lifecycle = { ...profile.model.lifecycle, shutdownDate };
      expect(
        openAiReleaseReadiness({ ...profile, model: { lifecycle } }, current),
      ).toMatchObject({ conflictsWithHorizon: true, ready: false });
    }
  });

  it("rejects an incomplete deprecation and shutdown on the horizon itself", () => {
    const approved = {
      acceptance: "approved",
      model: {
        lifecycle: { status: "deprecated", verifiedOn: dates.today },
      },
    } as const;
    expect(openAiReleaseReadiness(approved, dates)).toMatchObject({
      availability: "incomplete",
      ready: false,
    });
    expect(
      openAiReleaseReadiness(
        {
          ...approved,
          model: {
            lifecycle: {
              ...approved.model.lifecycle,
              shutdownDate: dates.supportThrough,
            },
          },
        },
        dates,
      ),
    ).toMatchObject({
      availability: "deprecated",
      conflictsWithHorizon: true,
      ready: false,
    });
  });

  it("requires complete metadata and a current lifecycle observation", () => {
    const approved = {
      ...candidate,
      acceptance: "approved" as const,
      model: {
        ...candidate.model,
        lifecycle: { ...candidate.model.lifecycle, verifiedOn: dates.today },
      },
    };
    expect(openAiReleaseReadiness(approved, dates).ready).toBe(true);
    expect(
      openAiReleaseReadiness({ ...approved, model: {} }, dates),
    ).toMatchObject({ availability: "incomplete", ready: false });
    expect(
      openAiReleaseReadiness(approved, {
        ...dates,
        today: "2026-12-10",
        verifiedSince: "2026-12-10",
      }),
    ).toMatchObject({ lifecycleCurrent: false, ready: false });
  });
});

describe("OpenAI usage receipts", () => {
  const profile = resolveOpenAiProfile("discovery", lunaDiscoveryProfile);

  it("uses actual model rates, charges cached input once and includes reasoning in output", () => {
    expect(
      readOpenAiResponseAccounting(
        {
          model: profile.modelId,
          usage: {
            input_tokens: 100,
            input_tokens_details: { cached_tokens: 20 },
            output_tokens: 50,
            output_tokens_details: { reasoning_tokens: 17 },
          },
        },
        profile,
        2200,
      ).usage,
    ).toEqual({
      inputTokens: 100,
      cachedInputTokens: 20,
      outputTokens: 50,
      reasoningTokens: 17,
      estimatedMicroUsd: 33.2,
    });
    expect(estimateOpenAiMicroUsd("gpt-6-luna", 100, 50)).toBe(35);
  });

  it("preserves historical estimates and reads generation traces without profile metadata", () => {
    expect(estimateOpenAiMicroUsd(legacyOpenAiModel, 1220, 509)).toBeCloseTo(
      1302.4,
    );
    const historical = { model: legacyOpenAiModel, estimatedMicroUsd: 1302.4 };
    expect(generationTraceSchema.parse(historical)).toEqual(historical);
  });

  it("distinguishes absent and impossible receipts without inventing usage", () => {
    expect(
      readOpenAiResponseAccounting({ usage: null }, profile, 2200),
    ).toMatchObject({
      usage: undefined,
      accounting: { usageReceipt: "absent", pricingAttribution: "unresolved" },
    });
    expect(
      readOpenAiResponseAccounting(
        {
          usage: {
            input_tokens: 1,
            output_tokens: 5,
            output_tokens_details: { reasoning_tokens: 6 },
          },
        },
        profile,
        2200,
      ),
    ).toMatchObject({
      usage: undefined,
      accounting: {
        usageReceipt: "invalid",
        usageFailure: "reasoning_exceeds_output",
      },
    });
  });
});

it("does not admit a non-scripted diagnostic without explicit live preflight", async () => {
  const prepare =
    vi.fn<Parameters<typeof runDiscoveryDiagnostic>[0]["prepare"]>();
  await expect(
    runDiscoveryDiagnostic({
      apiKey: "synthetic",
      profile: lunaDiscoveryProfile,
      signal: new AbortController().signal,
      prepare,
    }),
  ).rejects.toThrow(/matching preflight/);
  expect(prepare).not.toHaveBeenCalled();
});

it.each([miniDiscoveryProfile, nanoDiscoveryProfile] as const)(
  "blocks %s before preparation or native transport even with complete diagnostic attestations",
  async (profile) => {
    const prepare =
      vi.fn<Parameters<typeof runDiscoveryDiagnostic>[0]["prepare"]>();
    const transport = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", transport);
    vi.stubEnv("CI", "");
    vi.stubEnv("GITHUB_ACTIONS", "");
    try {
      await expect(
        runDiscoveryDiagnostic({
          apiKey: "synthetic",
          profile,
          sourceSha: "a".repeat(40),
          liveArguments: [
            "--execute-live",
            "--profile",
            profile,
            "--confirm-owner-approval",
            "--confirm-usage-reconciled",
            "--remaining-usd",
            "0.02",
            "--verified-estimate-usd",
            "0.00475",
          ],
          signal: new AbortController().signal,
          prepare,
        }),
      ).rejects.toThrow(/restricted to offline diagnostics/);
      expect(prepare).not.toHaveBeenCalled();
      expect(transport).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  },
);

it("blocks live diagnostic dispatch in CI even with candidate preflight and a key", async () => {
  const transport = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", transport);
  vi.stubEnv("CI", "true");
  const prepare =
    vi.fn<Parameters<typeof runDiscoveryDiagnostic>[0]["prepare"]>();
  try {
    await expect(
      runDiscoveryDiagnostic({
        apiKey: "synthetic",
        profile: lunaDiscoveryProfile,
        sourceSha: "a".repeat(40),
        liveArguments: [
          "--execute-live",
          "--profile",
          lunaDiscoveryProfile,
          "--confirm-owner-approval",
          "--confirm-usage-reconciled",
          "--remaining-usd",
          "0.02",
          "--verified-estimate-usd",
          "0.0021",
        ],
        signal: new AbortController().signal,
        prepare,
      }),
    ).rejects.toThrow(/outside CI/);
    expect(prepare).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});
