import { execFileSync } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
} from "node:fs/promises";
import { hostname, tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { nanoDiscoveryProfile, nanoOpenAiModel } from "@handovr/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  scriptedModel,
  wireProposal,
} from "../../../packages/discovery/tests/evaluation/scripted-model.ts";
import { simulation } from "../../../packages/discovery/tests/evaluation/simulation.ts";
import { prepareComparisonFixture } from "../scripts/discovery-evaluation.mjs";
import {
  nanoApprovalRecordId,
  runNanoScreen,
} from "../scripts/discovery-nano-screen.mjs";
import {
  approvedSnapshotPolicyAmendment,
  approvedSnapshotPolicyMerge,
  snapshotBaselineRecordId,
  snapshotPolicyStatusRecordId,
  snapshotReconciliationMode,
  snapshotRecordSha256,
} from "../scripts/discovery-nano-snapshot-policy.mjs";
import { qualityRecordStorage } from "../scripts/discovery-quality-storage.mjs";
import { formatUsdNano, parseUsdNano } from "../scripts/financial-decimal.mjs";
import { selectDiscoveryDiagnostic } from "../src/discovery/diagnostic.ts";

const { AbortController, Response } = globalThis;
const sha = "a".repeat(40);
const profileArgs = ["--profile", nanoDiscoveryProfile];
const args = ["--screen-nano", ...profileArgs];
const signal = () => new AbortController().signal;
const fixture = { scenario: "complete-process", turn: 1, prompt: "control" };
const missing = "__missing__";

function approval(overrides = {}) {
  const now = new Date(Date.now() - 1000).toISOString();
  return {
    runId: nanoApprovalRecordId,
    assignment: "M6-G-LA01",
    ownerApprovalRef: "synthetic approval",
    reconciliationRef: "6138f24d-7e89-43fa-b1bd-36b46cfb08b3",
    sourceProjectScope: {
      organizationId: "org-Synthetic",
      projectId: "proj_HandovrTest",
    },
    restrictedEvidenceApproved: true,
    projectAccessVerified: true,
    noPendingScreen: true,
    operator: userInfo().username,
    observer: "synthetic observer",
    host: hostname(),
    sourceSha: sha,
    profile: nanoDiscoveryProfile,
    model: nanoOpenAiModel,
    scenario: fixture.scenario,
    turn: 1,
    envelopeSha:
      "60eaab9fc5033cbc9048ff75c45ec423da98216ce30075984d2e4e1e1fc1e66a",
    billingBasis: "global-standard",
    pricingVerifiedAt: now,
    pricingEvidenceRef: "synthetic pricing evidence",
    postedDataCutoff: new Date(Date.parse(now) - 60_000).toISOString(),
    reconciledAt: now,
    approvedAt: now,
    observationWindowMs: 20_000,
    maximumRequests: 1,
    maximumUsd: "0.006000000",
    verifiedEstimateUsd: "0.004750000",
    postedUsd: "0.003968725",
    heldReservesUsd: "0.057000000",
    remainingUsd: "0.189031275",
    ...overrides,
  };
}

function reconciliation(raw = approval(), overrides = {}) {
  const cutoff = raw.postedDataCutoff;
  return {
    runId: raw.reconciliationRef,
    assignment: "M6-G-LA01",
    sourceProjectScope: raw.sourceProjectScope,
    sourceExportSha256: "a".repeat(64),
    reportingPeriodStart: new Date(
      Date.parse(cutoff) - 86400_000,
    ).toISOString(),
    reportingPeriodEnd: raw.reconciledAt,
    lastPopulatedBucketEnd: cutoff,
    exportGeneratedAt: null,
    downloadedAt: raw.reconciledAt,
    cutoffStatus: "verified",
    providerPostingCutoff: cutoff,
    postingCutoffEvidence: {
      kind: "provider-confirmed-completeness",
      reference: "synthetic provider confirmation",
      confirmedThrough: cutoff,
    },
    costRows: [
      {
        ...raw.sourceProjectScope,
        lineItem: "synthetic usage",
        bucketEnd: cutoff,
        amountUsd: raw.postedUsd,
        currency: "USD",
      },
    ],
    heldReservesUsd: raw.heldReservesUsd,
    delayedPostingStatus: "resolved",
    ...overrides,
  };
}

function memoryStorage(raw, evidence) {
  const entries = new Map();
  return {
    prepare: vi.fn(),
    readApproval: vi.fn(async () => raw),
    readReconciliation: vi.fn(async () => evidence ?? reconciliation(raw)),
    write: vi.fn(async (record) => {
      if (entries.has(record.runId)) throw new Error("already consumed");
      entries.set(record.runId, record);
    }),
  };
}

function usage(input, output, details = {}) {
  return {
    input_tokens: input,
    output_tokens: output,
    total_tokens: input + output,
    input_tokens_details: { cached_tokens: 0, ...details },
    output_tokens_details: { reasoning_tokens: 0 },
  };
}

async function scriptedResponse(context, overrides = {}, content) {
  const original = await scriptedModel(fixture.scenario, () => {}).analyzeTurn(
    context,
    signal(),
  );
  expect(original.ok).toBe(true);
  return Response.json(
    {
      model: nanoOpenAiModel,
      status: "completed",
      service_tier: "default",
      usage: usage(1000, 100, { cache_write_tokens: 0 }),
      output: [
        {
          type: "message",
          role: "assistant",
          content: content ?? [
            {
              type: "output_text",
              text: JSON.stringify(wireProposal(original.value)),
            },
          ],
        },
      ],
      ...overrides,
    },
    { headers: { "x-request-id": "req_syntheticprivate" } },
  );
}

function setup({
  raw = approval(),
  evidence,
  readCleanSource = () => sha,
  ...options
} = {}) {
  const storage = options.storage ?? memoryStorage(raw, evidence);
  const tokenize = options.tokenize ?? vi.fn(() => ({ counts: [2400] }));
  const transport =
    options.transport ??
    vi.fn(async () => {
      const { context } = await prepareComparisonFixture(fixture);
      return scriptedResponse(context);
    });
  const run = (input = {}) =>
    runNanoScreen(
      {
        args,
        signal: signal(),
        apiKey: "offline-synthetic-key",
        ...input,
      },
      { ...options, transport, storage, tokenize, readCleanSource },
    );
  return { run, transport, storage };
}

beforeEach(() => {
  vi.stubEnv("CI", "");
  vi.stubEnv("GITHUB_ACTIONS", "");
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Native transport prohibited in Nano tests");
    }),
  );
});
afterEach(() => {
  expect(globalThis.fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("M6-G-LA01 operator admission", () => {
  it("requires the dedicated mode and leaves ordinary Nano admission offline", () => {
    expect(selectDiscoveryDiagnostic(args).mode).toBe(
      "nano_one_request_screen",
    );
    expect(selectDiscoveryDiagnostic(profileArgs).mode).toBe("offline_dry_run");
    expect(() =>
      selectDiscoveryDiagnostic([...profileArgs, "--execute-live"]),
    ).toThrow(/offline/);
  });

  it.each([
    [
      "wrong profile",
      ["--screen-nano", "--profile", "openai-6-luna-discovery-v1"],
    ],
    ["streaming", [...args, "--stream"]],
    ["historical mode", [...args, "--prompt", "control"]],
    ["retention", [...args, "--retain-quality-record"]],
    ["ordinary live", [...args, "--execute-live"]],
    ["duplicate argument", [...args, "--screen-nano"]],
    ["unknown argument", [...args, "--other"]],
    ["offline", [...args, "--dry-run"]],
    ["untrusted cap override", [...args, "--maximum-usd", "0.010000000"]],
  ])("rejects %s", async (_label, invalidArgs) => {
    const { run, transport } = setup();
    await expect(run({ args: invalidArgs })).rejects.toThrow();
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    ["owner approval", "ownerApprovalRef", missing],
    ["reconciliation", "reconciliationRef", missing],
    ["verified estimate", "verifiedEstimateUsd", missing],
    ["wrong model", "model", "gpt-5.4-nano"],
    ["wrong profile", "profile", "openai-6-luna-discovery-v1"],
    ["wrong fixture", "scenario", "expense-approval"],
    ["wrong turn", "turn", 2],
    ["multiple requests", "maximumRequests", 2],
    ["regional billing", "billingBasis", "regional"],
    ["different max expenditure", "maximumUsd", "0.005000000"],
    ["larger max expenditure", "maximumUsd", "0.006000001"],
    ["eight-decimal maximum", "maximumUsd", "0.00600000"],
    ["eight-decimal estimate", "verifiedEstimateUsd", "0.00475000"],
    ["eight-decimal posted spend", "postedUsd", "0.00396872"],
    ["eight-decimal reserve", "heldReservesUsd", "0.05700000"],
    ["eight-decimal allowance", "remainingUsd", "0.18903127"],
    ["missing posting cutoff", "postedDataCutoff", missing],
    ["future posting cutoff", "postedDataCutoff", "2099-01-01T00:00:00Z"],
    [
      "cutoff later than reconciliation",
      "reconciledAt",
      "2001-01-01T00:00:00Z",
    ],
    ["missing pricing evidence", "pricingEvidenceRef", missing],
    ["stale pricing evidence", "pricingVerifiedAt", "2001-01-01T00:00:00Z"],
    ["operator acting as observer", "observer", userInfo().username],
    ["unapproved window", "observationWindowMs", 20001],
    ["unapproved evidence", "restrictedEvidenceApproved", false],
    ["uncertain earlier attempt", "noPendingScreen", false],
    ["stale cutoff", "postedDataCutoff", "2001-01-01T00:00:00Z"],
    ["unreconciled amounts", "postedUsd", "0.009000000"],
    ["released historic reserves", "heldReservesUsd", "0.054000000"],
    ["different operator host", "host", "synthetic-other-host"],
    ["different source SHA", "sourceSha", "b".repeat(40)],
  ])("rejects approval with %s", async (_label, key, value) => {
    const raw = approval({ [key]: value === missing ? undefined : value });
    const { run, transport, storage } = setup({ raw });
    await expect(run()).rejects.toThrow();
    expect(storage.write).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it.each(["CI", "GITHUB_ACTIONS"])(
    "rejects %s before touching approval",
    async (variable) => {
      vi.stubEnv(variable, "true");
      const { run, storage, transport } = setup();
      await expect(run()).rejects.toThrow(/outside CI/);
      expect(storage.prepare).not.toHaveBeenCalled();
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, "b".repeat(40)])(
    "fails closed on a dirty or changed checkout (%s)",
    async (current) => {
      const readCleanSource = vi
        .fn()
        .mockReturnValueOnce(sha)
        .mockReturnValue(current);
      const { run, storage, transport } = setup({ readCleanSource });
      await expect(run()).rejects.toThrow(/Source changed/);
      expect(storage.write).not.toHaveBeenCalled();
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it("refuses a different context even when fixture labels match", async () => {
    const prepared = await prepareComparisonFixture(fixture);
    prepared.context.data.priorQuestionKeys.push("different-context");
    const { run, transport } = setup({ prepareFixture: async () => prepared });
    await expect(run()).rejects.toThrow(/approved envelope/);
    expect(transport).not.toHaveBeenCalled();
  });

  it("requires a local tokenizer with room for provider framing", async () => {
    const { run, transport } = setup({ tokenize: () => ({ counts: [9900] }) });
    await expect(run()).rejects.toThrow(/padded input budget/);
    expect(transport).not.toHaveBeenCalled();
  });

  it("admits only one simultaneous invocation and consumes approval across storage instances", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "handovr-nano-")));
    try {
      const initial = qualityRecordStorage({ root });
      await initial.prepare();
      const deposit = approval();
      await initial.write(deposit);
      await initial.write(reconciliation(deposit));
      const transport = vi.fn(async () => {
        const { context } = await prepareComparisonFixture(fixture);
        return scriptedResponse(context);
      });
      const launch = () =>
        setup({ storage: qualityRecordStorage({ root }), transport }).run();
      const attempts = await Promise.allSettled([launch(), launch()]);
      expect(attempts.map(({ status }) => status).sort()).toEqual([
        "fulfilled",
        "rejected",
      ]);
      // Load the runner and its restricted store again in a fresh process.
      execFileSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "--input-type=module",
          "-e",
          `
          import { runNanoScreen } from "./scripts/discovery-nano-screen.mjs";
          import { qualityRecordStorage } from "./scripts/discovery-quality-storage.mjs";
          await runNanoScreen({
            args: ${JSON.stringify(args)},
            apiKey: "offline-synthetic-key",
            signal: new AbortController().signal,
          }, {
            transport: () => { throw new Error("replay reached transport"); },
            readCleanSource: () => "a".repeat(40),
            storage: qualityRecordStorage({ root: process.argv[1] }),
            tokenize: () => ({ counts: [2400] }),
          }).then(
            () => { throw new Error("replay was accepted"); },
            (error) => { if (error.code !== "record_exists") throw error; },
          );
        `,
          root,
        ],
        {
          cwd: fileURLToPath(new URL("../", import.meta.url)),
          stdio: "pipe",
          timeout: 20_000,
          windowsHide: true,
        },
      );
      expect(transport).toHaveBeenCalledOnce();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("Nano financial admission", () => {
  it.each([
    ["cap boundary", "0.187000000", "0.057000000", "0.006000000", true],
    ["one nano below cap", "0.187000001", "0.057000000", "0.005999999", false],
    ["one nano above cap", "0.186999999", "0.057000000", "0.006000001", true],
    [
      "one nano below reserve",
      "0.003968725",
      "0.056999999",
      "0.189031276",
      false,
    ],
    [
      "one nano above reserve",
      "0.003968725",
      "0.057000001",
      "0.189031274",
      true,
    ],
    ["ceiling exhausted", "0.250000000", "0.057000000", "0.000000000", false],
    ["above ceiling", "0.250000001", "0.057000000", "0.000000000", false],
    [
      "posted plus holds above ceiling",
      "0.194000000",
      "0.057000000",
      "0.000000000",
      false,
    ],
    ["negative remaining", "0.194000000", "0.057000000", "-0.001000000", false],
    [
      "one nano ledger mismatch",
      "0.003968725",
      "0.057000000",
      "0.189031276",
      false,
    ],
  ])(
    "checks %s in integer nanodollars",
    async (_label, postedUsd, heldReservesUsd, remainingUsd, accepted) => {
      const raw = approval({ postedUsd, heldReservesUsd, remainingUsd });
      const { run, storage, transport } = setup({ raw });
      if (accepted) {
        await expect(run()).resolves.toMatchObject({
          report: { maximumUsd: "0.006000000", transportSubmissions: 1 },
        });
        expect(transport).toHaveBeenCalledOnce();
      } else {
        await expect(run()).rejects.toThrow(
          /restricted owner approval|reconciled allowance/,
        );
        expect(storage.write).not.toHaveBeenCalled();
        expect(transport).not.toHaveBeenCalled();
      }
    },
  );

  it("matches exact nine-decimal source rows and keeps estimates out of posted expenditure", async () => {
    const raw = approval();
    const evidence = reconciliation(raw);
    const [row] = evidence.costRows;
    evidence.costRows = [
      { ...row, amountUsd: "0.003968724" },
      { ...row, amountUsd: "0.000000001", lineItem: "synthetic second item" },
    ];
    const { run } = setup({ raw, evidence });
    const { report } = await run();
    expect(report.usage.estimatedMicroUsd).toBe(325);
    expect(report).not.toHaveProperty("postedUsd");
    expect(() => JSON.stringify(report)).not.toThrow();
  });

  it.each([
    [
      "absent cutoff with blank subsequent bucket",
      (e) => ({
        ...e,
        cutoffStatus: "unavailable",
        providerPostingCutoff: null,
        postingCutoffEvidence: null,
        reportingPeriodEnd: new Date(Date.now() + 86400_000).toISOString(),
      }),
    ],
    [
      "export generation only",
      (e) => ({
        ...e,
        exportGeneratedAt: e.downloadedAt,
        postingCutoffEvidence: null,
      }),
    ],
    [
      "last populated bucket only",
      (e) => ({
        ...e,
        postingCutoffEvidence: {
          ...e.postingCutoffEvidence,
          kind: "last-populated-bucket",
        },
      }),
    ],
    [
      "reporting period end",
      (e) => ({
        ...e,
        providerPostingCutoff: e.reportingPeriodEnd,
      }),
    ],
    [
      "future provider cutoff",
      (e) => ({
        ...e,
        providerPostingCutoff: new Date(Date.now() + 86400_000).toISOString(),
      }),
    ],
    [
      "wrong project scope",
      (e) => ({
        ...e,
        sourceProjectScope: {
          ...e.sourceProjectScope,
          projectId: "proj_Other",
        },
      }),
    ],
    [
      "mixed-project cost rows",
      (e) => ({
        ...e,
        costRows: [
          ...e.costRows,
          { ...e.costRows[0], projectId: "proj_Other" },
        ],
      }),
    ],
    [
      "wrong currency",
      (e) => ({
        ...e,
        costRows: [{ ...e.costRows[0], currency: "EUR" }],
      }),
    ],
    [
      "export captured before the cutoff",
      (e) => ({
        ...e,
        exportGeneratedAt: e.reportingPeriodStart,
      }),
    ],
    [
      "mixed-organization cost rows",
      (e) => ({
        ...e,
        costRows: [{ ...e.costRows[0], organizationId: "org-Other" }],
      }),
    ],
    [
      "missing source evidence",
      (e) => ({ ...e, sourceExportSha256: undefined }),
    ],
    [
      "unresolved delayed charges",
      (e) => ({ ...e, delayedPostingStatus: "unresolved" }),
    ],
    ["different record ID", (e) => ({ ...e, runId: nanoApprovalRecordId })],
    [
      "different held reserves",
      (e) => ({ ...e, heldReservesUsd: "0.057000001" }),
    ],
    [
      "estimate instead of posted spend",
      (e) => ({
        ...e,
        costRows: [{ ...e.costRows[0], amountUsd: "0.004750000" }],
      }),
    ],
    [
      "sub-nanodollar provider source precision",
      (e) => ({
        ...e,
        costRows: [{ ...e.costRows[0], amountUsd: "0.0039687251" }],
      }),
    ],
  ])("blocks %s before a marker or submission", async (_label, change) => {
    const raw = approval();
    const { run, storage, transport } = setup({
      raw,
      evidence: change(reconciliation(raw)),
    });
    await expect(run()).rejects.toThrow(
      /reconciliation|cost rows|posted expenditure/,
    );
    expect(storage.write).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    ["approval deposit", "readApproval"],
    ["reconciliation record", "readReconciliation"],
  ])("blocks a missing restricted %s", async (recordName, read) => {
    const { run, storage, transport } = setup();
    storage[read].mockRejectedValueOnce(new Error("synthetic missing file"));
    await expect(run()).rejects.toThrow(`restricted ${recordName}`);
    expect(storage.write).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });
});

describe("owner-approved snapshot reconciliation", () => {
  const policyRef = "https://github.com/thepembeweb/handovr/pull/33";
  const amendmentRef = "https://github.com/thepembeweb/handovr/pull/38";
  const policyAuthority = {
    original: approvedSnapshotPolicyMerge,
    amendment: approvedSnapshotPolicyAmendment,
  };
  const amendmentAt = Date.parse(approvedSnapshotPolicyAmendment.mergedAt);
  const dayMs = 86_400_000;
  const expiryAt = Date.parse(approvedSnapshotPolicyMerge.mergedAt) + 7 * dayMs;
  const snapshotIds = [
    "6138f24d-7e89-43fa-b1bd-36b46cfb08b3",
    "7138f24d-7e89-43fa-b1bd-36b46cfb08b3",
    "8138f24d-7e89-43fa-b1bd-36b46cfb08b3",
  ];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-13T10:00:00Z"));
  });

  function snapshotScreen({
    history = [{}],
    approvalOverrides = {},
    bindSnapshots = (bindings) => bindings,
    storedRecords = (records) => records,
    buildProvenance = (records) => records,
    readSnapshotPolicyAuthority = () => policyAuthority,
    ...options
  } = {}) {
    const approved = approval();
    delete approved.postedDataCutoff;
    delete approved.remainingUsd;
    const identity = {
      reconciliationMode: snapshotReconciliationMode,
      policyVersion: "M6-G-LA01-OWNER-R02-3D",
      ownerPolicyApprovalRef: policyRef,
      policyEffectiveAt: policyAuthority.original.mergedAt,
      policyMergeSha: policyAuthority.original.sha,
      ownerPolicyAmendmentRef: amendmentRef,
      policyAmendmentReviewedHead: policyAuthority.amendment.reviewedHead,
      policyAmendmentEffectiveAt: policyAuthority.amendment.mergedAt,
      policyAmendmentMergeSha: policyAuthority.amendment.sha,
      residualReportingRiskAcknowledged: true,
    };
    const reportingPeriodStart = "2026-12-01T00:00:00Z";
    const records = history.map(
      ({ postedUsd = "0.004476235", observedAt, ...changes }, index) => {
        observedAt ??= Date.now() - (history.length - index) * 3600_000;
        const bucketEnd = "2026-12-11T00:00:00Z";
        return {
          ...identity,
          runId: snapshotIds[index],
          assignment: approved.assignment,
          initialReconciliationRef: snapshotIds[0],
          previousReconciliationRef: snapshotIds[index - 1] ?? null,
          sourceProjectScope: approved.sourceProjectScope,
          sourceExportSha256: String(index + 1).repeat(64),
          reportingPeriodStart,
          reportingPeriodEnd: new Date(
            (Math.floor(observedAt / 86_400_000) + 1) * 86_400_000,
          ).toISOString(),
          lastPopulatedBucketEnd: bucketEnd,
          exportRequestedAt: new Date(observedAt).toISOString(),
          exportGeneratedAt: null,
          downloadedAt: new Date(observedAt + 1000).toISOString(),
          reconciledAt: new Date(observedAt + 2000).toISOString(),
          cutoffStatus: "unavailable",
          providerPostingCutoff: null,
          postingCutoffEvidence: null,
          delayedPostingStatus: "unresolved",
          exposureEvidenceRef: "synthetic restricted cost review",
          heldReservesUsd: approved.heldReservesUsd,
          knownHeldUnpostedUsd: "0.003000000",
          knownAdditionalUnpostedUsd: "0.000000000",
          otherUnreservedCommitmentsUsd: "0.000000000",
          costRows: [
            {
              ...approved.sourceProjectScope,
              lineItem: "synthetic cost",
              bucketEnd,
              currency: "USD",
              amountUsd: postedUsd,
            },
          ],
          ...changes,
        };
      },
    );
    const last = records.at(-1);
    const provenance = buildProvenance(
      records.map((record, index) => {
        const exportRef = "synthetic original export " + index;
        return {
          ...identity,
          runId:
            "10000000-0000-4000-8000-" + String(index + 1).padStart(12, "0"),
          sourceProjectScope: record.sourceProjectScope,
          reconciliationRef: record.runId,
          reconciliationSha256: snapshotRecordSha256(record),
          sourceExportSha256: record.sourceExportSha256,
          captureEvidenceRef: "synthetic verified export capture " + index,
          observer: approved.observer,
          verifiedAt: record.reconciledAt,
          generatedAt: record.exportGeneratedAt,
          request:
            record.exportRequestedAt === null
              ? null
              : {
                  exportRef,
                  observedAt: record.exportRequestedAt,
                },
          download: {
            exportRef,
            observedAt: record.downloadedAt,
            archiveRef:
              "20000000-0000-4000-8000-" + String(index + 1).padStart(12, "0"),
          },
        };
      }),
    );
    const bindings = records.map((record, index) => ({
      reconciliationRef: record.runId,
      sourceExportSha256: record.sourceExportSha256,
      reconciliationSha256: snapshotRecordSha256(record),
      provenanceRef: provenance[index].runId,
      provenanceSha256: snapshotRecordSha256(provenance[index]),
    }));
    const seal = {
      ...identity,
      runId: snapshotBaselineRecordId,
      sourceProjectScope: approved.sourceProjectScope,
      ownerBaselineApprovalRef: "synthetic independent baseline decision",
      sealedAt: records[0].reconciledAt,
      initialSnapshot: bindings[0],
    };
    const status = {
      ...identity,
      runId: snapshotPolicyStatusRecordId,
      sourceProjectScope: approved.sourceProjectScope,
      ownerStatusRef: "synthetic current owner policy decision",
      statusAt: approvalOverrides.approvedAt ?? approved.approvedAt,
      state: "active",
      baselineSha256: snapshotRecordSha256(seal),
    };
    const postedUsd = history.at(-1).postedUsd ?? "0.004476235";
    const remaining =
      250_000_000n -
      parseUsdNano(postedUsd) -
      parseUsdNano(last.heldReservesUsd) -
      30_000_000n -
      6_000_000n;
    const raw = {
      ...approved,
      ...identity,
      reconciliationRef: last.runId,
      initialReconciliationRef: records[0].runId,
      reportingPeriodStart,
      reconciledAt: last.reconciledAt,
      postedUsd,
      heldReservesUsd: last.heldReservesUsd,
      dailyUnpostedExposureLimitUsd: "0.010000000",
      postingExposureWindowDays: 3,
      snapshotFreshnessHours: 24,
      delayedPostingExposureReserveUsd: "0.030000000",
      remainingAfterReservationsUsd: formatUsdNano(
        remaining < 0n ? 0n : remaining,
      ),
      snapshotBindings: bindSnapshots(bindings),
      ...approvalOverrides,
    };
    const storage = memoryStorage(raw);
    const byId = new Map(
      [...storedRecords(records), ...provenance, seal, status].map((record) => [
        record.runId,
        record,
      ]),
    );
    const archives = new Map(
      provenance.map(({ download, sourceExportSha256 }) => [
        download.archiveRef,
        sourceExportSha256,
      ]),
    );
    storage.hashCostExport = vi.fn(async (ref) => {
      if (!archives.has(ref)) throw new Error("synthetic archive missing");
      return archives.get(ref);
    });
    storage.readReconciliation.mockImplementation(async (ref) => {
      if (!byId.has(ref)) throw new Error("synthetic snapshot missing");
      return byId.get(ref);
    });
    return {
      ...setup({ raw, storage, readSnapshotPolicyAuthority, ...options }),
      records,
      raw,
      seal,
      status,
      provenance,
      archives,
      byId,
    };
  }

  async function expectBlocked(screen, reason) {
    await expect(screen.run()).rejects.toThrow(reason);
    expect(screen.storage.write).not.toHaveBeenCalled();
    expect(screen.transport).not.toHaveBeenCalled();
  }

  it("admits one scripted request at the historical balance and consumes the same execution slot", async () => {
    const screen = snapshotScreen();
    expect(screen.raw.remainingAfterReservationsUsd).toBe("0.152523765");
    await expect(screen.run()).resolves.toMatchObject({
      report: { mode: "scripted_transport", transportSubmissions: 1 },
    });
    await expect(screen.run()).rejects.toThrow(/already consumed/);
    expect(screen.transport).toHaveBeenCalledOnce();
  });

  it.each([
    ["0.157000000", "0.000000000", true],
    ["0.157000001", "0.000000000", false],
    ["0.250000001", "0.000000000", false],
  ])(
    "enforces an exact balance when posted expenditure is %s",
    async (postedUsd, balance, allowed) => {
      const screen = snapshotScreen({ history: [{ postedUsd }] });
      expect(screen.raw.remainingAfterReservationsUsd).toBe(balance);
      if (allowed)
        await expect(screen.run()).resolves.toMatchObject({ exitCode: 0 });
      else
        await expectBlocked(screen, /within the approved snapshot allowance/);
    },
  );

  it.each([
    [
      "daily limit absent",
      { dailyUnpostedExposureLimitUsd: undefined },
      /financial preflight/,
    ],
    [
      "daily limit changed",
      { dailyUnpostedExposureLimitUsd: "0.009999999" },
      /financial preflight/,
    ],
    [
      "daily limit one nanodollar high",
      { dailyUnpostedExposureLimitUsd: "0.010000001" },
      /financial preflight/,
    ],
    [
      "daily limit wrong precision",
      { dailyUnpostedExposureLimitUsd: "0.01" },
      /financial preflight/,
    ],
    [
      "window absent",
      { postingExposureWindowDays: undefined },
      /financial preflight/,
    ],
    ["one-day window", { postingExposureWindowDays: 1 }, /financial preflight/],
    [
      "seven-day window",
      { postingExposureWindowDays: 7 },
      /financial preflight/,
    ],
    [
      "superseded version",
      { policyVersion: "M6-G-LA01-OWNER-R02" },
      /financial preflight/,
    ],
    [
      "amendment reference missing",
      { ownerPolicyAmendmentRef: undefined },
      /financial preflight/,
    ],
    [
      "amendment merge changed",
      { policyAmendmentMergeSha: "c".repeat(40) },
      /verified PR #33 and PR #38/,
    ],
    [
      "amendment reviewed head changed",
      { policyAmendmentReviewedHead: "c".repeat(40) },
      /verified PR #33 and PR #38/,
    ],
    [
      "amendment time changed",
      { policyAmendmentEffectiveAt: "2026-12-12T15:41:03Z" },
      /verified PR #33 and PR #38/,
    ],
    [
      "amendment time changed by less than one millisecond",
      { policyAmendmentEffectiveAt: "2026-12-12T15:41:02.000001Z" },
      /financial preflight/,
    ],
    [
      "window excessive",
      { postingExposureWindowDays: 8 },
      /financial preflight/,
    ],
    [
      "wrong policy mode",
      { reconciliationMode: "unapproved" },
      /financial preflight/,
    ],
    [
      "missing residual risk acceptance",
      { residualReportingRiskAcknowledged: undefined },
      /financial preflight/,
    ],
    [
      "unapproved freshness",
      { snapshotFreshnessHours: 25 },
      /financial preflight/,
    ],
    [
      "policy reference absent",
      { ownerPolicyApprovalRef: undefined },
      /financial preflight/,
    ],
    [
      "policy reference substituted",
      {
        ownerPolicyApprovalRef:
          "https://github.com/thepembeweb/handovr/pull/32",
      },
      /financial preflight/,
    ],
    [
      "absence of separate execution approval",
      { ownerApprovalRef: policyRef },
      /separate screening approval/,
    ],
    [
      "the amendment used as the execution approval",
      { ownerApprovalRef: amendmentRef },
      /separate screening approval/,
    ],
    [
      "missing execution approval",
      { ownerApprovalRef: undefined },
      /financial preflight/,
    ],
    [
      "earlier attempt uncertain",
      { noPendingScreen: false },
      /financial preflight/,
    ],
    [
      "policy merge changed",
      { policyMergeSha: "c".repeat(40) },
      /verified PR #33/,
    ],
    [
      "activation moved forward",
      { policyEffectiveAt: "2026-12-12T09:00:00Z" },
      /verified PR #33/,
    ],
    [
      "daily product changed",
      { delayedPostingExposureReserveUsd: "0.029999999" },
      /exact reservations/,
    ],
    [
      "reserve one nanodollar high",
      { delayedPostingExposureReserveUsd: "0.030000001" },
      /exact reservations/,
    ],
    [
      "historical reserve used for the current window",
      { delayedPostingExposureReserveUsd: "0.070000000" },
      /exact reservations/,
    ],
    [
      "remaining after cap overstated",
      { remainingAfterReservationsUsd: "0.152523766" },
      /exact reservations/,
    ],
    [
      "remaining after cap negative",
      { remainingAfterReservationsUsd: "-0.000000001" },
      /financial preflight/,
    ],
    [
      "historical hold reduced",
      { heldReservesUsd: "0.056999999" },
      /including all held reserves/,
    ],
    [
      "project changed",
      {
        sourceProjectScope: {
          organizationId: "org-Synthetic",
          projectId: "proj_Other",
        },
      },
      /original, independently sealed reconciliation baseline/,
    ],
    [
      "reporting period origin changed",
      { reportingPeriodStart: "2026-12-02T00:00:00Z" },
      /Handovr snapshot history/,
    ],
  ])("blocks %s", async (_label, approvalOverrides, error) => {
    await expectBlocked(snapshotScreen({ approvalOverrides }), error);
  });

  it("fails closed when the execution source lacks verified PR #33 merge ancestry", async () => {
    const screen = snapshotScreen();
    // The real ancestry reader cannot attest the synthetic source SHA.
    const run = () =>
      runNanoScreen(
        { args, apiKey: "offline-synthetic-key", signal: signal() },
        {
          transport: screen.transport,
          storage: screen.storage,
          readCleanSource: () => sha,
        },
      );
    await expectBlocked({ ...screen, run }, /active, verified PR #33/);
    expect(screen.storage.readReconciliation).not.toHaveBeenCalled();
  });

  it.each([
    ["missing original ancestry", { amendment: policyAuthority.amendment }],
    ["missing amendment ancestry", { original: policyAuthority.original }],
    [
      "wrong verified original SHA",
      {
        ...policyAuthority,
        original: { ...policyAuthority.original, sha: "c".repeat(40) },
      },
    ],
    [
      "wrong verified amendment SHA",
      {
        ...policyAuthority,
        amendment: { ...policyAuthority.amendment, sha: "c".repeat(40) },
      },
    ],
    [
      "wrong verified amendment time",
      {
        ...policyAuthority,
        amendment: {
          ...policyAuthority.amendment,
          mergedAt: "2026-12-12T15:41:02.001Z",
        },
      },
    ],
    [
      "amendment before original authority",
      {
        ...policyAuthority,
        amendment: {
          ...policyAuthority.amendment,
          mergedAt: "2026-12-11T15:20:23.999Z",
        },
      },
    ],
    [
      "amendment after original expiry",
      {
        ...policyAuthority,
        amendment: {
          ...policyAuthority.amendment,
          mergedAt: "2026-12-18T15:20:24.001Z",
        },
      },
    ],
  ])(
    "rejects %s before reading any reconciliation",
    async (_name, authority) => {
      const screen = snapshotScreen({
        readSnapshotPolicyAuthority: () => authority,
      });
      await expectBlocked(screen, /verified PR #33 and PR #38/);
      expect(screen.storage.readReconciliation).not.toHaveBeenCalled();
    },
  );

  it("requires amendment ancestry even from the exact PR #33 merge", async () => {
    const source = approvedSnapshotPolicyMerge.sha;
    const screen = snapshotScreen({ approvalOverrides: { sourceSha: source } });
    const run = () =>
      runNanoScreen(
        { args, apiKey: "offline-synthetic-key", signal: signal() },
        {
          transport: screen.transport,
          storage: screen.storage,
          readCleanSource: () => source,
        },
      );
    await expectBlocked({ ...screen, run }, /verified PR #33 and PR #38/);
    expect(screen.storage.readReconciliation).not.toHaveBeenCalled();
  });

  it.each([-1, 0])(
    "checks the amendment-effective boundary at offset %i ms",
    async (offset) => {
      const now = amendmentAt + offset;
      vi.setSystemTime(now);
      const screen = snapshotScreen({
        history: [{ observedAt: now - 2000 }],
        approvalOverrides: { approvedAt: new Date(now).toISOString() },
      });
      if (offset === 0)
        await expect(screen.run()).resolves.toMatchObject({ exitCode: 0 });
      else await expectBlocked(screen, /verified PR #33 and PR #38/);
    },
  );

  it("rejects screening approval signed before the amendment", async () => {
    const at = "2026-12-12T15:41:01.999Z";
    await expectBlocked(
      snapshotScreen({
        history: [{ observedAt: Date.parse(at) - 2000 }],
        approvalOverrides: { approvedAt: at, pricingVerifiedAt: at },
      }),
      /verified PR #33 and PR #38/,
    );
  });

  it.each([-1, 0])(
    "checks the 72-hour boundary with a fresh refresh at offset %i ms",
    async (offset) => {
      const sealedAt = Date.parse("2026-12-13T10:00:00Z");
      vi.setSystemTime(sealedAt + 3 * dayMs + offset);
      const screen = snapshotScreen({
        history: [{ observedAt: sealedAt - 2000 }, {}],
      });
      if (offset < 0)
        await expect(screen.run()).resolves.toMatchObject({ exitCode: 0 });
      else
        await expectBlocked(
          screen,
          /delayed-posting exposure window has expired/,
        );
    },
  );

  it("expires at the seventh day boundary measured from the policy merge", async () => {
    vi.setSystemTime(expiryAt - 1);
    await expect(snapshotScreen().run()).resolves.toMatchObject({
      exitCode: 0,
    });
    vi.setSystemTime(expiryAt);
    const expired = snapshotScreen();
    await expectBlocked(expired, /verified PR #33/);
    expect(expired.storage.readReconciliation).not.toHaveBeenCalled();
  });

  it.each([
    ["0.034476234", "0.000000000", true],
    ["0.034476235", "0.000000000", true],
    ["0.034476236", "0.000000000", false],
    ["0.014476235", "0.019999999", true],
    ["0.014476235", "0.020000000", true],
    ["0.014476235", "0.020000001", false],
  ])(
    "checks cumulative older-bucket posted %s and unresolved %s",
    async (postedUsd, knownAdditionalUnpostedUsd, allowed) => {
      const screen = snapshotScreen({
        history: [{}, { postedUsd, knownAdditionalUnpostedUsd }],
      });
      if (allowed)
        await expect(screen.run()).resolves.toMatchObject({ exitCode: 0 });
      else await expectBlocked(screen, /delayed-posting contingency/);
    },
  );

  it("preserves a higher OpenAI hold on refresh", async () => {
    const hold = { heldReservesUsd: "0.058000000" };
    const screen = snapshotScreen({ history: [hold, hold] });
    expect(screen.raw.remainingAfterReservationsUsd).toBe("0.151523765");
    await expect(screen.run()).resolves.toMatchObject({ exitCode: 0 });
  });

  it("rejects a snapshot with an unresolved amount above the contingency", async () => {
    await expectBlocked(
      snapshotScreen({
        history: [{ knownAdditionalUnpostedUsd: "0.030000001" }],
      }),
      /delayed-posting contingency/,
    );
  });

  it("binds later snapshots to the original reconciliation and adds backfilled charges", async () => {
    const screen = snapshotScreen({
      history: [{}, { postedUsd: "0.014476235" }, { postedUsd: "0.034476235" }],
    });
    await expect(screen.run()).resolves.toMatchObject({ exitCode: 0 });
    expect(
      screen.storage.readReconciliation.mock.calls
        .map(([ref]) => ref)
        .filter((ref) => snapshotIds.includes(ref)),
    ).toEqual(snapshotIds);
    await expectBlocked(
      snapshotScreen({
        history: [
          {},
          { postedUsd: "0.014476235" },
          { postedUsd: "0.034476236" },
        ],
      }),
      /delayed-posting contingency/,
    );
  });

  it.each([
    [
      "unposted plus observed charges exceed the contingency",
      [
        {},
        { postedUsd: "0.014476235", knownAdditionalUnpostedUsd: "0.020000001" },
      ],
      /delayed-posting contingency/,
    ],
    [
      "a correction would reduce already counted charges",
      [{}, { postedUsd: "0.024476235" }, { postedUsd: "0.014476235" }],
      /changed or missing cost rows/,
    ],
    [
      "the previous snapshot was omitted",
      [{}, { previousReconciliationRef: null }],
      /ordered Handovr snapshot history/,
    ],
    [
      "the protected hold was reduced on refresh",
      [{ heldReservesUsd: "0.058000000" }, {}],
      /preservation of all held reserves/,
    ],
    [
      "charges attributed to existing holds exceed those holds",
      [{ knownHeldUnpostedUsd: "0.057000001" }],
      /preservation of all held reserves/,
    ],
    [
      "other known commitments have no reserve",
      [{ otherUnreservedCommitmentsUsd: "0.000000001" }],
      /known commitments/,
    ],
    [
      "visible expenditure omits part of the retained cumulative ledger",
      [{ postedUsd: "0.004476234" }],
      /coverage of the retained Handovr ledger/,
    ],
    [
      "no verified generation or export request timestamp is present",
      [{ exportRequestedAt: null }],
      /fresh and ordered Handovr snapshot/,
    ],
    [
      "an old export was copied at a newer download time",
      [{ exportGeneratedAt: "2026-12-10T08:00:00Z" }],
      /fresh and ordered Handovr snapshot/,
    ],
    [
      "a provider completeness claim was inserted",
      [{ providerPostingCutoff: "2026-12-12T00:00:00Z" }],
      /complete restricted snapshot/,
    ],
  ])("blocks when %s", async (_description, history, error) => {
    await expectBlocked(snapshotScreen({ history }), error);
  });

  it("rejects new costs that would otherwise conceal omitted historical expenditure", async () => {
    const [record] = snapshotScreen().records;
    const [retainedRow] = record.costRows;
    const newBucketEnd = "2026-12-13T00:00:00Z";
    await expectBlocked(
      snapshotScreen({
        history: [
          {
            postedUsd: "0.004476235",
            costRows: [{ ...retainedRow, bucketEnd: newBucketEnd }],
            lastPopulatedBucketEnd: newBucketEnd,
          },
        ],
      }),
      /coverage of the retained Handovr ledger/,
    );
  });

  it("does not allow a live invocation to inject a policy merge", async () => {
    await expect(
      runNanoScreen(
        { args, apiKey: "offline-synthetic-key", signal: signal() },
        { readSnapshotPolicyAuthority: () => policyAuthority },
      ),
    ).rejects.toThrow(/test dependencies require an injected transport/);
  });
  it("rejects cross-project rows, wrong currency, and duplicate cost rows", async () => {
    const [record] = snapshotScreen().records;
    const [row] = record.costRows;
    for (const costRows of [
      [{ ...row, projectId: "proj_Other" }],
      [{ ...row, organizationId: "org-Other" }],
      [{ ...row, currency: "EUR" }],
      [row, row],
    ]) {
      await expectBlocked(
        snapshotScreen({ history: [{ costRows }] }),
        /scoped USD cost rows|restricted snapshot evidence/,
      );
    }
  });

  it("rejects a duplicate record, tampered export digest, and edits to bound snapshot data", async () => {
    await expectBlocked(
      snapshotScreen({ bindSnapshots: ([first]) => [first, first] }),
      /distinct reconciliation records/,
    );
    await expectBlocked(
      snapshotScreen({
        bindSnapshots: ([first]) => [
          { ...first, sourceExportSha256: "0".repeat(64) },
        ],
      }),
      /original, independently sealed reconciliation baseline/,
    );
    await expectBlocked(
      snapshotScreen({
        storedRecords: ([record]) => [
          {
            ...record,
            knownAdditionalUnpostedUsd: "0.000000001",
          },
        ],
      }),
      /matching, fresh and ordered/,
    );
  });

  it("blocks a fresh approval that substitutes a later snapshot for the sealed baseline", async () => {
    const original = snapshotScreen();
    const later = snapshotScreen({
      history: [
        {
          runId: snapshotIds[1],
          initialReconciliationRef: snapshotIds[1],
          postedUsd: "0.034476236",
        },
      ],
      approvalOverrides: { initialReconciliationRef: snapshotIds[1] },
    });
    later.byId.set(snapshotBaselineRecordId, original.seal);
    later.byId.set(snapshotPolicyStatusRecordId, original.status);
    await expectBlocked(
      later,
      /original, independently sealed reconciliation baseline/,
    );
  });

  it("requires the independently sealed baseline even with a valid screening approval", async () => {
    const screen = snapshotScreen();
    screen.byId.delete(snapshotBaselineRecordId);
    await expectBlocked(screen, /restricted reconciliation record/);

    const changed = snapshotScreen();
    changed.byId.set(snapshotBaselineRecordId, {
      ...changed.seal,
      ownerBaselineApprovalRef: "changed baseline decision",
    });
    await expectBlocked(
      changed,
      /active policy authorization for the sealed baseline/,
    );
  });

  it("rejects the superseded baseline even if presented at the new slot", async () => {
    const screen = snapshotScreen();
    screen.byId.set(snapshotBaselineRecordId, {
      ...screen.seal,
      runId: "9f363467-6df6-4b5e-8eb8-3b7573d416f5",
      policyVersion: "M6-G-LA01-OWNER-R02",
    });
    await expectBlocked(screen, /independently sealed reconciliation baseline/);
  });

  it("requires a versioned amendment binding on every snapshot and provenance", async () => {
    await expectBlocked(
      snapshotScreen({
        history: [{ policyVersion: "M6-G-LA01-OWNER-R02" }],
      }),
      /complete restricted snapshot evidence/,
    );
    await expectBlocked(
      snapshotScreen({
        buildProvenance: ([first]) => [
          { ...first, policyAmendmentMergeSha: "c".repeat(40) },
        ],
      }),
      /original Cost export provenance to match/,
    );
  });

  it("never reopens a marker consumed under the superseded policy", async () => {
    const screen = snapshotScreen();
    const executionId = "624e08ed-93ed-48b0-83fd-69d391a08f01";
    await screen.storage.write({ runId: executionId, state: "consumed" });
    screen.storage.write.mockClear();
    await expect(screen.run()).rejects.toThrow(/already consumed/);
    expect(screen.storage.write).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ runId: executionId, state: "consumed" }),
      expect.anything(),
      { durable: true },
    );
    expect(screen.transport).not.toHaveBeenCalled();
  });

  it("blocks transport if the overall policy expires after the marker", async () => {
    vi.setSystemTime(expiryAt - 1);
    const screen = snapshotScreen();
    const read = screen.storage.readReconciliation.getMockImplementation();
    let statusChecks = 0;
    screen.storage.readReconciliation.mockImplementation(async (ref) => {
      if (ref === snapshotPolicyStatusRecordId && ++statusChecks === 3)
        vi.setSystemTime(expiryAt);
      return read(ref);
    });
    await expect(screen.run()).resolves.toMatchObject({
      exitCode: 1,
      report: {
        transportSubmissions: 0,
        transportDisposition: "not_submitted",
      },
    });
    expect(screen.storage.write.mock.calls[0][0]).toMatchObject({
      state: "consumed",
    });
    expect(screen.transport).not.toHaveBeenCalled();
  });

  it.each(["missing", "revoked", "invalid"])(
    "blocks %s policy status before creating the marker",
    async (state) => {
      const screen = snapshotScreen();
      if (state === "missing") screen.byId.delete(snapshotPolicyStatusRecordId);
      else
        screen.byId.set(snapshotPolicyStatusRecordId, {
          ...screen.status,
          state,
        });
      await expectBlocked(
        screen,
        /current policy authorization|active policy authorization/,
      );
    },
  );

  it("rechecks owner policy revocation after preparation and before creating the marker", async () => {
    const screen = snapshotScreen({
      tokenize: () => {
        screen.byId.set(snapshotPolicyStatusRecordId, {
          ...screen.status,
          state: "revoked",
        });
        return { counts: [2400] };
      },
    });
    await expectBlocked(screen, /active policy authorization/);
  });

  it.each([
    "policy revoked",
    "status unavailable",
    "screening withdrawn",
    "screening replaced",
  ])(
    "keeps the marker consumed and blocks final submission when %s",
    async (change) => {
      const screen = snapshotScreen();
      const ensureWrite = screen.storage.write.getMockImplementation();
      screen.storage.write.mockImplementationOnce(async (...args) => {
        await ensureWrite(...args);
        if (change === "policy revoked") {
          screen.byId.set(snapshotPolicyStatusRecordId, {
            ...screen.status,
            state: "revoked",
          });
        } else if (change === "status unavailable") {
          screen.byId.delete(snapshotPolicyStatusRecordId);
        } else if (change === "screening withdrawn") {
          screen.storage.readApproval.mockRejectedValueOnce(
            new Error("synthetic withdrawal"),
          );
        } else {
          screen.storage.readApproval.mockResolvedValueOnce({
            ...screen.raw,
            ownerApprovalRef: "different screening approval",
          });
        }
      });
      await expect(screen.run()).resolves.toMatchObject({
        exitCode: 1,
        report: {
          transportSubmissions: 0,
          transportDisposition: "not_submitted",
        },
      });
      expect(screen.storage.write.mock.calls[0][0]).toMatchObject({
        state: "consumed",
      });
      expect(screen.transport).not.toHaveBeenCalled();
    },
  );

  it("rechecks freshness after waiting for authorization at transport admission", async () => {
    const screen = snapshotScreen();
    const readRecord =
      screen.storage.readReconciliation.getMockImplementation();
    let statusChecks = 0;
    screen.storage.readReconciliation.mockImplementation(async (ref) => {
      if (ref === snapshotPolicyStatusRecordId && ++statusChecks === 3)
        vi.setSystemTime(
          Date.parse(screen.records[0].exportRequestedAt) + 86_400_001,
        );
      return readRecord(ref);
    });
    await expect(screen.run()).resolves.toMatchObject({
      exitCode: 1,
      report: {
        transportSubmissions: 0,
        transportDisposition: "not_submitted",
      },
    });
    expect(statusChecks).toBe(3);
    expect(screen.storage.write.mock.calls[0][0]).toMatchObject({
      state: "consumed",
    });
    expect(screen.transport).not.toHaveBeenCalled();
  });

  it("fails closed when the original download has no verified request pair", async () => {
    await expectBlocked(
      snapshotScreen({
        buildProvenance: ([first]) => [{ ...first, request: null }],
      }),
      /original Cost export provenance to match/,
    );
    await expectBlocked(
      snapshotScreen({
        buildProvenance: ([first]) => [
          {
            ...first,
            request: {
              ...first.request,
              exportRef: "different attested export",
            },
          },
        ],
      }),
      /original Cost export provenance to match/,
    );
  });

  it("requires original download evidence even when provider generation time is known", async () => {
    const generatedAt = "2026-12-13T08:59:30.000Z";
    await expect(
      snapshotScreen({
        history: [{ exportGeneratedAt: generatedAt, exportRequestedAt: null }],
      }).run(),
    ).resolves.toMatchObject({ exitCode: 0 });
    const missing = snapshotScreen({
      history: [{ exportGeneratedAt: generatedAt, exportRequestedAt: null }],
    });
    missing.byId.delete(missing.provenance[0].runId);
    await expectBlocked(missing, /restricted reconciliation record/);
  });

  it("rejects changed provenance, missing archives, and archived bytes with the wrong digest", async () => {
    const changed = snapshotScreen();
    const [provenance] = changed.provenance;
    changed.byId.set(provenance.runId, {
      ...provenance,
      captureEvidenceRef: "changed capture evidence",
    });
    await expectBlocked(changed, /original Cost export provenance to match/);

    const missing = snapshotScreen();
    missing.archives.clear();
    await expectBlocked(missing, /protected original Cost export archive/);

    const mismatch = snapshotScreen();
    mismatch.archives.set(
      mismatch.provenance[0].download.archiveRef,
      "0".repeat(64),
    );
    await expectBlocked(mismatch, /original Cost export bytes to match/);
  });

  it("requires a new original export even when independently observed snapshots have identical bytes", async () => {
    const history = [{}, { sourceExportSha256: "1".repeat(64) }];
    await expect(snapshotScreen({ history }).run()).resolves.toMatchObject({
      exitCode: 0,
    });
    const replay = snapshotScreen({
      history,
      buildProvenance: ([first, last]) => [
        first,
        {
          ...last,
          request: { ...last.request, exportRef: first.download.exportRef },
          download: { ...last.download, exportRef: first.download.exportRef },
        },
      ],
    });
    await expectBlocked(replay, /distinct original Cost export/);
  });

  it("measures 24-hour freshness from observation and rechecks it immediately before the marker", async () => {
    const screen = snapshotScreen({
      tokenize: () => {
        vi.setSystemTime(
          Date.parse(screen.records[0].exportRequestedAt) + 86_400_001,
        );
        return { counts: [2400] };
      },
    });
    vi.setSystemTime(
      Date.parse(screen.records[0].exportRequestedAt) + 86_400_000,
    );
    await expectBlocked(screen, /snapshot freshness/);
  });

  it("admits a snapshot at exactly 24 hours of age", async () => {
    const screen = snapshotScreen();
    vi.setSystemTime(Date.parse(screen.records[0].exportRequestedAt) + dayMs);
    await expect(screen.run()).resolves.toMatchObject({ exitCode: 0 });
  });

  it("keeps the marker consumed and sends nothing if freshness expires during its durable write", async () => {
    const screen = snapshotScreen();
    const ensureWrite = screen.storage.write.getMockImplementation();
    screen.storage.write.mockImplementationOnce(async (...args) => {
      await ensureWrite(...args);
      vi.setSystemTime(
        Date.parse(screen.records[0].exportRequestedAt) + 86_400_001,
      );
    });
    await expect(screen.run()).rejects.toThrow(/snapshot freshness/);
    expect(screen.storage.write).toHaveBeenCalledTimes(1);
    expect(screen.storage.write.mock.calls[0][0]).toMatchObject({
      state: "consumed",
    });
    expect(screen.transport).not.toHaveBeenCalled();
  });
});

describe("R02 marker durability admission", () => {
  it.each(["write", "file sync", "directory sync"])(
    "fails closed before entering transport on marker %s failure",
    async (phase) => {
      const { run, storage, transport } = setup();
      storage.write.mockRejectedValueOnce(
        new Error(`synthetic marker ${phase} failure`),
      );
      await expect(run()).rejects.toThrow(`marker ${phase} failure`);
      expect(storage.write).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ state: "consumed" }),
        expect.anything(),
        { durable: true },
      );
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it("retains the unconfirmed record when the process exits before late headers", async () => {
    const temp = await realpath(tmpdir());
    const root = await mkdtemp(join(temp, "handovr-nano-exit-"));
    try {
      const directory = join(root, ".m6-evaluation-records");
      await mkdir(directory, { mode: 0o700 });
      const restrictedAcl = {
        status: "inspected",
        ownerMatches: true,
        protected: true,
        entries: [{ principal: "operator", flags: 3, fullControl: true }],
      };
      const storage = qualityRecordStorage({
        root,
        windows: async () => restrictedAcl,
      });
      const deposit = approval();
      await storage.write(deposit);
      await storage.write(reconciliation(deposit));
      execFileSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "--input-type=module",
          "-e",
          `
          import { runNanoScreen } from "./scripts/discovery-nano-screen.mjs";
          import { qualityRecordStorage } from "./scripts/discovery-quality-storage.mjs";
          const controller = new AbortController();
          const { report } = await runNanoScreen({
            args: ${JSON.stringify(args)},
            apiKey: "offline-synthetic-key",
            signal: controller.signal,
          }, {
            readCleanSource: () => "a".repeat(40),
            storage: qualityRecordStorage({
              root: process.argv[1], windows: async () => (${JSON.stringify(restrictedAcl)}),
            }),
            tokenize: () => ({ counts: [2400] }),
            transport: () => {
              queueMicrotask(() => controller.abort());
              return new Promise(() => {});
            },
          });
          if (report.outcome !== "cancelled" || report.transportSubmissions !== 1)
            throw new Error("Expected one interrupted scripted submission.");
        `,
          root,
        ],
        {
          cwd: fileURLToPath(new URL("../", import.meta.url)),
          stdio: "pipe",
          timeout: 20_000,
          windowsHide: true,
        },
      );
      const files = await readdir(directory);
      expect(files).toHaveLength(4);
      const records = await Promise.all(
        files.map(async (file) =>
          JSON.parse(await readFile(join(directory, file), "utf8")),
        ),
      );
      const report = records.find(
        ({ transportDisposition }) => transportDisposition === "unconfirmed",
      );
      expect(report).toMatchObject({
        outcome: "cancelled",
        application: null,
        transportSubmissions: 1,
      });
      expect(report).not.toHaveProperty("providerRequestId");
      expect(records).toContainEqual(
        expect.objectContaining({
          runId: report.executionId,
          state: "consumed",
        }),
      );
      expect(
        records.some(({ reconciliationStatus }) => reconciliationStatus),
      ).toBe(false);
    } finally {
      expect(dirname(await realpath(root))).toBe(temp);
      await rm(root, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("M6-G-LA01 receipt and proposal validation", () => {
  it("applies the validated proposal and keeps provider identity out of the public result", async () => {
    const { run, transport, storage } = setup();
    const { report, exitCode } = await run();
    expect(exitCode).toBe(0);
    expect(report).toMatchObject({
      mode: "scripted_transport",
      transportSubmissions: 1,
      retryCount: 0,
      fallbackCount: 0,
      providerCompleted: true,
      proposalSchemaValid: true,
      applicationDeadline: "pass",
      application: { committed: true },
      responseAccounting: {
        returnedModelId: nanoOpenAiModel,
        usageReceipt: "valid",
      },
      pricing: {
        attribution: "profile_rates",
        reportedServiceTier: "default",
        cacheWriteTokens: 0,
      },
      usage: { state: "known", totalTokens: 1100, estimatedMicroUsd: 325 },
    });
    const marks = Object.values(report.milestonesMsSinceProcessStart);
    expect(
      marks.every(
        (value, i) => value !== null && (!i || value >= marks[i - 1]),
      ),
    ).toBe(true);
    expect(transport).toHaveBeenCalledOnce();
    expect(JSON.stringify(report)).not.toMatch(
      /req_syntheticprivate|offline-synthetic-key|proposal":/,
    );
    expect(storage.write).toHaveBeenNthCalledWith(
      2,
      { ...report, providerRequestId: "req_syntheticprivate" },
      undefined,
      { durable: true },
    );
  });

  it("keeps valid usage and proposal evidence when both cache-write fields are absent", async () => {
    const { context } = await prepareComparisonFixture(fixture);
    const transport = vi.fn(() =>
      scriptedResponse(context, {
        usage: usage(1000, 100),
      }),
    );
    const { report, exitCode } = await setup({ transport }).run();
    expect(exitCode).toBe(1);
    expect(report).toMatchObject({
      outcome: "ok",
      proposalSchemaValid: true,
      application: { committed: true },
      responseAccounting: {
        usageReceipt: "valid",
        pricingAttribution: "unresolved",
      },
      pricing: {
        attribution: "unresolved",
        cacheWriteTokens: null,
        cacheWriteLifetimes: null,
        reasons: ["cache_write_evidence_missing"],
      },
      usage: {
        state: "known",
        inputTokens: 1000,
        outputTokens: 100,
        totalTokens: 1100,
      },
    });
    expect(report.usage).not.toHaveProperty("estimatedMicroUsd");
    expect(transport).toHaveBeenCalledOnce();
  });

  it("accepts complete zero lifetime counts without an aggregate cache-write count", async () => {
    const { context } = await prepareComparisonFixture(fixture);
    const transport = vi.fn(() =>
      scriptedResponse(context, {
        usage: usage(1000, 100, {
          cache_write_tokens_details: { ttl_30m_tokens: 0, ttl_12h_tokens: 0 },
        }),
      }),
    );
    const { report, exitCode } = await setup({ transport }).run();
    expect(exitCode).toBe(0);
    expect(report).toMatchObject({
      pricing: {
        attribution: "profile_rates",
        cacheWriteTokens: 0,
        cacheWriteLifetimes: { minutes30: 0, hours12: 0 },
      },
      usage: { state: "known", estimatedMicroUsd: 325 },
    });
  });

  it("keeps the attempt consumed if final evidence cannot be flushed", async () => {
    const { run, storage, transport } = setup();
    storage.write
      .mockImplementationOnce(storage.write.getMockImplementation())
      .mockRejectedValueOnce(new Error("synthetic evidence write failure"));
    await expect(run()).rejects.toThrow("synthetic evidence write failure");
    expect(storage.write).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ providerCompleted: true }),
      undefined,
      { durable: true },
    );
    await expect(run()).rejects.toThrow("already consumed");
    expect(transport).toHaveBeenCalledOnce();
  });

  it.each([
    ["missing usage", { usage: undefined }, null, "ok"],
    [
      "partial usage",
      { usage: { input_tokens: 20, output_tokens: 10 } },
      null,
      "invalid_output",
    ],
    [
      "unrecognized write usage",
      { usage: usage(20, 10, { cache_creation_tokens: 1 }) },
      null,
      "invalid_output",
    ],
    ["missing tier", { service_tier: undefined }, null, "ok"],
    ["unsupported tier", { service_tier: "flex" }, null, "ok"],
    [
      "positive cache writes",
      { usage: usage(20, 10, { cache_write_tokens: 1 }) },
      null,
      "ok",
    ],
    [
      "positive lifetime cache writes without an aggregate",
      {
        usage: usage(20, 10, {
          cache_write_tokens_details: { ttl_30m_tokens: 0, ttl_12h_tokens: 1 },
        }),
      },
      null,
      "ok",
    ],
    [
      "partial cache-write lifetime details",
      {
        usage: usage(20, 10, {
          cache_write_tokens_details: { ttl_30m_tokens: 0 },
        }),
      },
      null,
      "invalid_output",
    ],
    [
      "aggregate zero contradicted by a positive lifetime",
      {
        usage: usage(20, 10, {
          cache_write_tokens: 0,
          cache_write_tokens_details: { ttl_30m_tokens: 1, ttl_12h_tokens: 0 },
        }),
      },
      null,
      "invalid_output",
    ],
    [
      "uncertain cache writes",
      { usage: usage(20, 10, { cache_write_tokens: "unknown" }) },
      null,
      "invalid_output",
    ],
    [
      "over input budget",
      { usage: usage(10_001, 100, { cache_write_tokens: 0 }) },
      null,
      "ok",
    ],
    [
      "over context budget",
      { usage: usage(400_000, 2_200) },
      null,
      "invalid_output",
    ],
    ["over output budget", { usage: usage(20, 2_201) }, null, "invalid_output"],
    [
      "model identity mismatch",
      { model: "gpt-6-luna" },
      null,
      "invalid_output",
    ],
    ["incomplete", { status: "incomplete" }, null, "invalid_output"],
  ])(
    "leaves financial attribution unresolved for %s",
    async (_name, overrides, content, outcome) => {
      const { context } = await prepareComparisonFixture(fixture);
      const transport = vi.fn(async () =>
        scriptedResponse(context, overrides, content),
      );
      const { report, exitCode } = await setup({ transport }).run();
      expect(exitCode).toBe(1);
      expect(report).toMatchObject({
        outcome,
        pricing: { attribution: "unresolved" },
        transportSubmissions: 1,
      });
      expect(report.usage).not.toHaveProperty("estimatedMicroUsd");
      expect(transport).toHaveBeenCalledOnce();
    },
  );

  it.each([
    [
      "refusal",
      [{ type: "refusal", refusal: "synthetic refused" }],
      "invalid_envelope",
    ],
    ["invalid JSON", [{ type: "output_text", text: "{" }], "invalid_proposal"],
    [
      "strict-schema failure",
      [{ type: "output_text", text: "{}" }],
      "invalid_proposal",
    ],
  ])(
    "rejects %s without applying the proposal",
    async (_name, content, validity) => {
      const { context } = await prepareComparisonFixture(fixture);
      const transport = vi.fn(async () =>
        scriptedResponse(context, {}, content),
      );
      const { report, exitCode } = await setup({ transport }).run();
      expect(exitCode).toBe(1);
      expect(report).toMatchObject({
        responseValidity: validity,
        application: null,
        transportSubmissions: 1,
      });
    },
  );

  it("rejects cross-scope evidence after a structurally valid proposal", async () => {
    const { context } = await prepareComparisonFixture(fixture);
    const model = await scriptedModel(fixture.scenario, () => {}).analyzeTurn(
      context,
      signal(),
    );
    const proposal = wireProposal(model.value);
    const foreign = simulation("nano-screen-foreign-interview");
    foreign.admit("The other interview starts.");
    const outside = foreign.admit("Another team checks requests.");
    proposal.newClaims[0].sourceTurnIds.push(outside.turnId);
    const content = [{ type: "output_text", text: JSON.stringify(proposal) }];
    const transport = vi.fn(async () => scriptedResponse(context, {}, content));
    const { report, exitCode } = await setup({ transport }).run();
    expect(exitCode).toBe(1);
    expect(report).toMatchObject({
      proposalSchemaValid: true,
      application: { outcome: "failure", committed: false },
    });
  });
});

describe("M6-G-LA01 timing and interruption", () => {
  it.each([
    [6400, "pass"],
    [6600, "fail"],
  ])(
    "classifies a %d ms completion against the model deadline",
    async (delay, expected) => {
      const prepared = await prepareComparisonFixture(fixture);
      vi.useFakeTimers({
        toFake: ["performance", "setTimeout", "clearTimeout"],
      });
      const transport = vi.fn(async () => {
        await new Promise((resolve) => globalThis.setTimeout(resolve, delay));
        return scriptedResponse(prepared.context);
      });
      const pending = setup({
        transport,
        prepareFixture: async () => prepared,
      }).run();
      await vi.advanceTimersByTimeAsync(delay);
      const { report } = await pending;
      expect(report).toMatchObject({
        outcome: "ok",
        applicationDeadline: expected,
        providerCompleted: true,
      });
      expect(report.milestonesMsSinceProcessStart.bodyCompleted).toBe(delay);
      expect(transport).toHaveBeenCalledOnce();
    },
  );

  it.each(["timeout", "cancelled"])(
    "fences late transport completion after %s and prevents retry",
    async (outcome) => {
      const prepared = await prepareComparisonFixture(fixture);
      vi.useFakeTimers({
        toFake: ["performance", "setTimeout", "clearTimeout"],
      });
      const controller = new AbortController();
      const transport = vi.fn(async () => {
        await new Promise((resolve) => globalThis.setTimeout(resolve, 21_000));
        return scriptedResponse(prepared.context);
      });
      const { run, storage } = setup({
        transport,
        prepareFixture: async () => prepared,
      });
      const pending = run({ signal: controller.signal });
      await vi.advanceTimersByTimeAsync(10);
      if (outcome === "cancelled") controller.abort();
      else await vi.advanceTimersByTimeAsync(20_000);
      const { report, exitCode } = await pending;
      expect(exitCode).toBe(1);
      expect(report).toMatchObject({
        outcome,
        transportDisposition: "unconfirmed",
        transportSubmissions: 1,
        application: null,
        applicationDeadline: "fail",
        milestonesMsSinceProcessStart: {
          headersReceived: null,
          bodyCompleted: null,
        },
      });
      expect(storage.write).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(21_000);
      expect(storage.write).toHaveBeenNthCalledWith(2, report, undefined, {
        durable: true,
      });
      expect(storage.write.mock.calls[1][0]).not.toHaveProperty(
        "providerRequestId",
      );
      expect(storage.write).toHaveBeenNthCalledWith(
        3,
        {
          runId: expect.any(String),
          executionId: report.executionId,
          requestSha256: report.requestSha256,
          sourceSha: sha,
          model: nanoOpenAiModel,
          providerRequestId: "req_syntheticprivate",
          observedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/u),
          originalTransportDisposition: "unconfirmed",
          reconciliationStatus: "identifier_observed",
          schemaVersion: 1,
        },
        undefined,
        { durable: true },
      );
      expect(storage.write.mock.lastCall[0].runId).not.toBe(report.executionId);
      expect(JSON.stringify(report)).not.toContain("req_syntheticprivate");
      expect(report).toMatchObject({
        outcome,
        application: null,
        transportDisposition: "unconfirmed",
      });
      await expect(run()).rejects.toThrow(/consumed/);
      expect(transport).toHaveBeenCalledOnce();
    },
  );
});

describe("R02 late reconciliation", () => {
  async function startLateTransport({
    storage = memoryStorage(approval()),
  } = {}) {
    const prepared = await prepareComparisonFixture(fixture);
    vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
    const reply = Promise.withResolvers();
    const transport = vi.fn(() => reply.promise);
    const { run } = setup({
      storage,
      transport,
      prepareFixture: async () => prepared,
    });
    const pending = run();
    await vi.advanceTimersByTimeAsync(20_000);
    return { pending, reply, run, storage, transport };
  }

  it.each([undefined, "req_bad/value"])(
    "keeps the terminal report when late headers provide no valid identifier (%s)",
    async (id) => {
      const { pending, reply, storage, transport } = await startLateTransport();
      const { report } = await pending;
      reply.resolve(
        new Response(null, { headers: id ? { "x-request-id": id } : {} }),
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(storage.write).toHaveBeenCalledTimes(2);
      expect(storage.write.mock.lastCall[0]).toEqual(report);
      expect(report).toMatchObject({
        outcome: "timeout",
        transportDisposition: "unconfirmed",
        application: null,
      });
      expect(transport).toHaveBeenCalledOnce();
    },
  );

  it("retains one late identifier when the response is repeated before the terminal write settles", async () => {
    const storage = memoryStorage(approval());
    const originalWrite = storage.write.getMockImplementation();
    const terminalWrite = Promise.withResolvers();
    storage.write
      .mockImplementationOnce(originalWrite)
      .mockImplementationOnce(async (record, ...options) => {
        await terminalWrite.promise;
        return originalWrite(record, ...options);
      });
    const { pending, reply, transport } = await startLateTransport({ storage });
    expect(storage.write).toHaveBeenCalledTimes(2);
    reply.resolve(
      new Response(null, { headers: { "x-request-id": "req_syntheticfirst" } }),
    );
    reply.resolve(
      new Response(null, {
        headers: { "x-request-id": "req_syntheticsecond" },
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(storage.write).toHaveBeenCalledTimes(2);
    terminalWrite.resolve();
    const { report } = await pending;
    await vi.advanceTimersByTimeAsync(0);
    expect(storage.write).toHaveBeenCalledTimes(3);
    expect(storage.write.mock.lastCall[0]).toMatchObject({
      executionId: report.executionId,
      providerRequestId: "req_syntheticfirst",
      reconciliationStatus: "identifier_observed",
    });
    expect(transport).toHaveBeenCalledOnce();
  });

  it.each([false, true])(
    "keeps the marker consumed when late reconciliation sync fails (failure record also fails: %s)",
    async (failureRecordFails) => {
      const log = vi
        .spyOn(globalThis.console, "error")
        .mockImplementation(() => {});
      try {
        const { pending, reply, run, storage, transport } =
          await startLateTransport();
        const { report } = await pending;
        storage.write.mockRejectedValueOnce(
          new Error("untrusted req_syntheticlate"),
        );
        if (failureRecordFails)
          storage.write.mockRejectedValueOnce(new Error("write refused"));
        reply.resolve(
          new Response(null, {
            headers: { "x-request-id": "req_syntheticlate" },
          }),
        );
        await vi.advanceTimersByTimeAsync(0);
        expect(storage.write).toHaveBeenNthCalledWith(2, report, undefined, {
          durable: true,
        });
        expect(storage.write).toHaveBeenNthCalledWith(
          4,
          {
            runId: expect.any(String),
            executionId: report.executionId,
            requestSha256: report.requestSha256,
            sourceSha: sha,
            model: nanoOpenAiModel,
            observedAt: expect.any(String),
            originalTransportDisposition: "unconfirmed",
            reconciliationStatus: "identifier_retention_unconfirmed",
            schemaVersion: 1,
          },
          undefined,
          { durable: true },
        );
        expect(log).toHaveBeenCalledOnce();
        expect(log).toHaveBeenCalledWith(
          expect.stringContaining(
            failureRecordFails
              ? "could not be persisted"
              : "restricted reconciliation failure record",
          ),
        );
        expect(JSON.stringify(log.mock.calls)).not.toContain(
          "req_syntheticlate",
        );
        await expect(run()).rejects.toThrow(/consumed/);
        expect(transport).toHaveBeenCalledOnce();
      } finally {
        log.mockRestore();
      }
    },
  );
});
