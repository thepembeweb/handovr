import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  legacyDiscoveryProfile,
  lunaDiscoveryProfile,
} from "@handovr/contracts";
import {
  discoveryInstructions,
  discoveryPromptVersion,
} from "@handovr/discovery/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readGold } from "../../../packages/discovery/tests/evaluation/evaluation.ts";
import {
  scriptedModel,
  wireProposal,
} from "../../../packages/discovery/tests/evaluation/scripted-model.ts";
import {
  applyComparisonProposal,
  buildQualityRecord,
  prepareComparisonFixture,
  prepareQualityDirectory,
  writeQualityRecord,
} from "../scripts/discovery-evaluation.mjs";
import {
  compactnessInstruction,
  compactPromptVersion,
  comparisonFixtureRevision,
} from "../src/discovery/diagnostic-comparison.js";
import {
  runDiscoveryDiagnostic,
  selectDiscoveryDiagnostic,
} from "../src/discovery/diagnostic.js";
import {
  discoveryRequestBody,
  openAiDiscoveryModel,
} from "../src/discovery/model-adapter.js";

const scenarios = ["complete-process", "expense-approval"];
const base = ["--profile", lunaDiscoveryProfile, "--stream"];
const selection = (scenario = "complete-process", prompt = "compact") => ({
  scenario,
  prompt,
  turn: 1,
});
const flags = (
  scenario = "complete-process",
  prompt = "compact",
  turn = "1",
) => ["--scenario", scenario, "--prompt", prompt, "--turn", turn];
const authorized = [
  "--execute-live",
  "--confirm-owner-approval",
  "--confirm-usage-reconciled",
  "--remaining-usd",
  "0.195",
  "--verified-estimate-usd",
  "0.00235",
];
const proofSha = "a".repeat(40);
const { AbortController, Response } = globalThis;
const signal = () => new AbortController().signal;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function syntheticStream(proposal, overrides = {}, trailing = false) {
  const text = JSON.stringify(proposal);
  const output = [
    {
      id: "reasoning-synthetic",
      type: "reasoning",
      summary: ["private-reasoning-marker"],
    },
    {
      id: "message-synthetic",
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text }],
    },
  ];
  const frames = [
    {
      type: "response.completed",
      sequence_number: 1,
      response: {
        id: "provider-envelope-marker",
        object: "response",
        model: "gpt-6-luna",
        status: "completed",
        service_tier: "default",
        usage: { input_tokens: 20, output_tokens: 10 },
        output,
        ...overrides,
      },
    },
  ];
  if (trailing) frames.push({ type: "unexpected.event", sequence_number: 2 });
  return new Response(
    frames.map((frame) => "data: " + JSON.stringify(frame) + "\n\n").join(""),
    {
      headers: { "content-type": "text/event-stream" },
    },
  );
}

async function proposed(fixture) {
  const result = await scriptedModel(fixture.scenario.id, () => {}).analyzeTurn(
    fixture.context,
    signal(),
  );
  expect(result.ok).toBe(true);
  return result.value;
}

async function dispatch(fixture, comparison, proposal, overrides, trailing) {
  const fetcher = vi.fn(async () =>
    syntheticStream(proposal, overrides, trailing),
  );
  const observeValidatedProposal = vi.fn();
  const result = await runDiscoveryDiagnostic({
    apiKey: "synthetic-credential-marker",
    signal: signal(),
    prepare: () => fixture.context,
    sourceSha: proofSha,
    comparison,
    profile: lunaDiscoveryProfile,
    observationMode: "streaming",
    transport: fetcher,
    observeValidatedProposal,
  });
  return { result, fetcher, observeValidatedProposal };
}

describe("M6-B4 matched prompt admission", () => {
  it("keeps existing selection offline with a key present", () => {
    vi.stubEnv("OPENAI_API_KEY", "synthetic-credential-marker");
    expect(selectDiscoveryDiagnostic([])).toMatchObject({
      mode: "offline_dry_run",
      profile: legacyDiscoveryProfile,
      comparison: undefined,
      retainQualityRecord: false,
    });
    expect(selectDiscoveryDiagnostic([...base, ...flags()]).mode).toBe(
      "offline_dry_run",
    );
  });

  it.each([
    ["unknown fixture", [...base, ...flags("incident-management")]],
    [
      "unsupported turn",
      [...base, ...flags("complete-process", "control", "2")],
    ],
    [
      "noncanonical ordinal",
      [...base, ...flags("complete-process", "control", "01")],
    ],
    [
      "arbitrary instructions",
      [...base, ...flags("complete-process", "User supplied prompt")],
    ],
    ["missing flags", [...base, "--prompt", "compact"]],
    ["invalid profile", ["--profile", "openai-custom", "--stream", ...flags()]],
    [
      "wrong model",
      ["--profile", legacyDiscoveryProfile, "--stream", ...flags()],
    ],
    ["nonstreaming", base.slice(0, -1).concat(flags())],
    ["external input", [...base, ...flags(), "--input", "user-file.json"]],
    ["duplicate options", [...base, ...flags(), "--prompt", "control"]],
    ["unapproved live", [...base, ...flags(), "--execute-live"]],
    ["unapproved retention", [...base, ...flags(), "--retain-quality-record"]],
    [
      "retention on old mode",
      [...base, ...authorized, "--retain-quality-record"],
    ],
  ])("rejects %s", (_case, args) => {
    expect(() => selectDiscoveryDiagnostic(args)).toThrow();
  });

  it("allows restricted retention with all existing live attestations", () => {
    expect(
      selectDiscoveryDiagnostic([
        ...base,
        ...flags(),
        ...authorized,
        "--retain-quality-record",
      ]),
    ).toMatchObject({
      mode: "authorized_live_provider",
      retainQualityRecord: true,
      comparison: selection(),
    });
  });

  it("blocks a fully attested comparison in CI before preparation or submission", async () => {
    vi.stubEnv("CI", "1");
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const prepare = vi.fn();
    await expect(
      runDiscoveryDiagnostic({
        apiKey: "synthetic-credential-marker",
        signal: signal(),
        prepare,
        sourceSha: proofSha,
        comparison: selection(),
        profile: lunaDiscoveryProfile,
        observationMode: "streaming",
        liveArguments: [...base, ...flags(), ...authorized],
      }),
    ).rejects.toThrow(/outside CI/u);
    expect(prepare).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects changed context before submission", async () => {
    const fixture = await prepareComparisonFixture(selection());
    fixture.context.data.objective += " unrelated scope";
    const { result, fetcher, observeValidatedProposal } = await dispatch(
      fixture,
      selection(),
      {},
    );
    expect(result).toMatchObject({
      outcome: "preparation_failure",
      transportSubmissions: 0,
    });
    expect(fetcher).not.toHaveBeenCalled();
    expect(observeValidatedProposal).not.toHaveBeenCalled();
  });

  it("rejects a changed fixture revision", () => {
    expect(() => readGold("sha256:" + "0".repeat(64))).toThrow(
      /fixture revision/u,
    );
    expect(readGold(comparisonFixtureRevision).version).toBe(
      "m2-discovery-fixtures-v1",
    );
  });
});

describe("M6-B4 request parity", () => {
  it.each(scenarios)(
    "keeps %s matched on the actual submitted request",
    async (scenario) => {
      const control = selectDiscoveryDiagnostic([
        ...base,
        ...flags(scenario, "control"),
      ]).comparison;
      const compact = selectDiscoveryDiagnostic([
        ...base,
        ...flags(scenario, "compact"),
      ]).comparison;
      const first = await prepareComparisonFixture(control);
      const second = await prepareComparisonFixture(compact);
      expect(first.context).toEqual(second.context);
      expect(first.request.turnId).toBe("turn:synthetic-1");
      expect(first.context.data.currentTurn.text).toBe(
        first.scenario.turns[0].answer,
      );
      const wire = wireProposal(await proposed(first));
      const a = await dispatch(first, control, wire);
      const b = await dispatch(second, compact, wire);
      for (const probe of [a, b]) {
        expect(probe.fetcher).toHaveBeenCalledTimes(1);
        expect(probe.result).toMatchObject({
          outcome: "ok",
          observationMode: "streaming",
          deadlineMs: 20_000,
          scenario,
          turn: 1,
          transportSubmissions: 1,
          retryCount: 0,
          fixtureRevision: comparisonFixtureRevision,
        });
      }
      const { instructions: aInstructions, ...aBody } = JSON.parse(
        a.fetcher.mock.calls[0][1].body,
      );
      const { instructions: bInstructions, ...bBody } = JSON.parse(
        b.fetcher.mock.calls[0][1].body,
      );
      expect(aBody).toEqual(bBody);
      expect(bBody).toMatchObject({
        model: "gpt-6-luna",
        input: [{ role: "user", content: JSON.stringify(first.context.data) }],
        reasoning: { effort: "none" },
        store: false,
        tools: [],
        max_output_tokens: 2200,
        stream: true,
        text: {
          format: { type: "json_schema", strict: true, name: "analyze_turn" },
        },
      });
      expect(aInstructions).toBe(discoveryInstructions);
      expect(bInstructions).toBe(
        discoveryInstructions + "\n" + compactnessInstruction,
      );
      expect(a.result.promptVersion).toBe(discoveryPromptVersion);
      expect(b.result.promptVersion).toBe(compactPromptVersion);
      expect(b.result.promptBytes).toBe(Buffer.byteLength(bInstructions));
    },
  );

  it.each([
    [
      legacyDiscoveryProfile,
      7849,
      "f37ea9f8e5dc47046d9a97285be6a3d431cdadd93b5443e122d9fd7ca7f6dc63",
    ],
    [
      lunaDiscoveryProfile,
      7866,
      "7f24a6a8f2f70a727d5cfb61abfe1ad85c1ab5346c79931ee243b227960f4b89",
    ],
  ])(
    "keeps the accepted production bytes and SHA-256 for %s",
    async (profile, byteLength, sha) => {
      const fixture = await prepareComparisonFixture(selection());
      const fetcher = vi.fn(async () => new Response(null, { status: 429 }));
      await openAiDiscoveryModel(
        { apiKey: "synthetic-credential-marker", profile },
        fetcher,
      ).analyzeTurn(fixture.context, signal());
      const body = fetcher.mock.calls[0][1].body;
      expect(body).toBe(discoveryRequestBody(fixture.context, profile));
      expect(Buffer.byteLength(body)).toBe(byteLength);
      expect(createHash("sha256").update(body).digest("hex")).toBe(sha);
      expect(JSON.parse(body).instructions).toBe(discoveryInstructions);
      expect(JSON.parse(body)).not.toHaveProperty("stream");
    },
  );
});

describe("M6-B4 synthetic adjudication", () => {
  it.each(scenarios)(
    "retains only the validated %s proposal and scoped application",
    async (scenario) => {
      const comparison = selection(scenario);
      const fixture = await prepareComparisonFixture(comparison);
      const proposal = await proposed(fixture);
      const { result, observeValidatedProposal } = await dispatch(
        fixture,
        comparison,
        wireProposal(proposal),
      );
      const accepted = observeValidatedProposal.mock.calls[0][0];
      expect(accepted).toEqual(proposal);
      const applied = await applyComparisonProposal(
        fixture,
        accepted,
        result.model,
        signal(),
      );
      expect(applied.application).toMatchObject({
        outcome: fixture.annotatedTurn.outcome,
        committed: true,
      });
      expect(applied.application.coverageAfter).toBeCloseTo(
        fixture.annotatedTurn.coverage,
        10,
      );
      expect(fixture.annotatedTurn.intents).toContain(applied.question.intent);
      expect(
        fixture.sim
          .snapshot()
          .claims.every(
            (claim) =>
              claim.projectId === fixture.sim.scope.projectId &&
              claim.interviewId === fixture.sim.scope.interviewId,
          ),
      ).toBe(true);
      const record = buildQualityRecord(result, fixture, accepted, applied);
      expect(record).toMatchObject({
        sourceSha: proofSha,
        scenario,
        proposal: accepted,
        fixtureRevision: comparisonFixtureRevision,
        evidenceReferences: {
          sourceTurnId: "turn:synthetic-1",
          goldClaimIds: ["gold:1", "gold:2", "gold:3", "gold:4"],
        },
        reviewer: { verdict: null },
      });
      const dir = await mkdtemp(join(tmpdir(), "handovr-comparison-test-"));
      try {
        const output = await prepareQualityDirectory(dir);
        expect(await readdir(output)).toEqual([]);
        await writeQualityRecord(output, record);
        const filename = join(output, result.runId + ".json");
        const contents = await readFile(filename, "utf8");
        expect(contents).toBe(JSON.stringify(record, null, 2) + "\n");
        expect(contents).not.toMatch(
          /private-reasoning-marker|provider-envelope-marker|synthetic-credential-marker|response\.completed/u,
        );
        expect(JSON.stringify(result)).not.toContain(
          proposal.newClaims[0].statement,
        );
        await expect(writeQualityRecord(output, record)).rejects.toMatchObject({
          code: "EEXIST",
        });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

  it("retains deterministic rejection without committing unsupported source references", async () => {
    const comparison = selection();
    const fixture = await prepareComparisonFixture(comparison);
    const proposal = await proposed(fixture);
    proposal.newClaims[0].sourceTurnIds = ["turn:foreign"];
    const { result, observeValidatedProposal } = await dispatch(
      fixture,
      comparison,
      wireProposal(proposal),
    );
    expect(result.outcome).toBe("ok");
    const accepted = observeValidatedProposal.mock.calls[0][0];
    const applied = await applyComparisonProposal(
      fixture,
      accepted,
      result.model,
      signal(),
    );
    expect(applied.application).toMatchObject({
      outcome: "failure",
      reason: "invalid_evidence",
      committed: false,
      appliedClaimIds: [],
    });
    expect(fixture.sim.snapshot().claims).toHaveLength(0);
    expect(
      buildQualityRecord(result, fixture, accepted, applied).application
        .outcome,
    ).toBe("failure");
  });

  it.each([
    ["schema failure", {}, {}, false],
    [
      "invalid receipt",
      null,
      { usage: { input_tokens: -1, output_tokens: 10 } },
      false,
    ],
    ["identity mismatch", null, { model: "gpt-other" }, false],
    ["unclean terminal stream", null, {}, true],
  ])(
    "suppresses the proposal for %s",
    async (_case, content, overrides, trailing) => {
      const comparison = selection();
      const fixture = await prepareComparisonFixture(comparison);
      const wire = content ?? wireProposal(await proposed(fixture));
      const { result, observeValidatedProposal } = await dispatch(
        fixture,
        comparison,
        wire,
        overrides,
        trailing,
      );
      expect(result.outcome).not.toBe("ok");
      expect(observeValidatedProposal).not.toHaveBeenCalled();
      expect(fixture.sim.snapshot().claims).toHaveLength(0);
    },
  );

  it("only exposes allowlisted pricing information in the redacted diagnostic", async () => {
    const comparison = selection();
    const fixture = await prepareComparisonFixture(comparison);
    const { result } = await dispatch(
      fixture,
      comparison,
      wireProposal(await proposed(fixture)),
      {
        service_tier: "private-tier-marker",
        raw_billing_identifier: "private-billing-marker",
        usage: {
          input_tokens: 20,
          output_tokens: 10,
          provider: "raw-usage-marker",
        },
      },
    );
    expect(result.pricing).toMatchObject({
      reasons: ["service_tier_unverified"],
      reportedServiceTier: "unrecognized",
    });
    expect(result.usage).toEqual({
      state: "known",
      inputTokens: 20,
      outputTokens: 10,
    });
    expect(JSON.stringify(result)).not.toMatch(
      /private-tier-marker|private-billing-marker|raw-usage-marker/u,
    );
  });
});
