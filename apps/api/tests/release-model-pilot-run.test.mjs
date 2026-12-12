import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { artifactFixture, scriptedArtifacts } from "./artifact-evaluation.js";
import {
  pilotApprovalId,
  pilotAssignment,
  pilotRecordDigest,
  pilotRecords,
} from "../scripts/release-model-pilot-approval.mjs";
import { prepareReleaseModelPilot } from "../scripts/release-model-pilot-fixtures.mjs";
import { runReleasePilotSlot } from "../scripts/release-model-pilot-run.mjs";

const sourceSha = "a".repeat(40);
const reconciliationRef = "47ac8ea2-f467-47a5-9ed9-305edcc77273";
const archiveRef = "451b8787-bbdb-4c0f-a80a-424967b20af2";
const archiveSha256 = "b".repeat(64);
const scope = { organization: "org-fixture", project: "proj_fixture" };
const identity = { operator: "operator-fixture", host: "local-fixture" };
const instant = Date.parse("2026-12-12T03:00:00Z");
const iso = (delta) => new Date(instant + delta).toISOString();
const tokenCounts = { discovery: 1218, artifact: 1988 };
let prepared;

beforeAll(async () => {
  prepared = await prepareReleaseModelPilot();
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(instant);
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockRejectedValue(new Error("Native fetch prohibited in pilot tests")),
  );
});
afterEach(() => {
  expect(globalThis.fetch).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function approvedCase() {
  const reconciliation = {
    runId: reconciliationRef,
    assignment: pilotAssignment,
    status: "independently_reviewed",
    reviewer: "reviewer-fixture",
    reviewRef: "reviewed-test-ledger",
    scope,
    archiveRef,
    archiveSha256,
    reportingStartUtc: "2026-12-01T00:00:00Z",
    reportingEndExclusiveUtc: "2026-12-13T00:00:00Z",
    observedAtUtc: iso(-600_000),
    reviewedAtUtc: iso(-120_000),
    validUntilUtc: iso(60 * 60_000),
    visiblePostedUsd: "0.004476235",
    existingHoldsUsd: "0.057000000",
    otherCommitmentsUsd: "0.001000000",
    posting: {
      mode: "reconciled",
      evidenceRef: "test-cutoff-evidence",
      cutoffUtc: iso(-600_000),
    },
    remainingBeforePilotUsd: "0.187523765",
  };
  const approval = {
    runId: pilotApprovalId,
    assignment: pilotAssignment,
    status: "approved",
    ownerApprovalRef: "test-owner-approval",
    executionReviewRef: "test-reviewed-execution",
    exactSource: sourceSha,
    ...identity,
    reviewer: reconciliation.reviewer,
    scope,
    evidenceRetentionApproved: true,
    billingBasis: "global-standard",
    pricingEvidenceRef: "test-pricing",
    pricingVerifiedAtUtc: iso(-120_000),
    pricingValidUntilUtc: iso(60 * 60_000),
    reconciliationRef,
    reconciliationSha256: pilotRecordDigest(reconciliation),
    maximumUsd: "0.051000000",
    approvedAtUtc: iso(-60_000),
    startsAtUtc: iso(-1000),
    expiresAtUtc: iso(15 * 60_000),
    slots: Object.fromEntries(
      Object.entries(prepared).map(([workload, slot]) => [
        workload,
        {
          model: slot.profile.modelId,
          requestSha256: slot.requestSha256,
          exactInputTokens: tokenCounts[workload],
          tokenCountEvidenceRef: "test-token-count-evidence",
          inputTokenLimit: slot.inputTokenLimit,
          outputTokenLimit: slot.outputTokenLimit,
          deadlineMs: slot.deadlineMs,
          reserveUsd: workload === "discovery" ? "0.016000000" : "0.035000000",
          maximumAttempts: 1,
          retries: 0,
          inputUsdPerMillion:
            slot.profile.model.pricing.uncachedInputPerMillion,
          cachedInputUsdPerMillion:
            slot.profile.model.pricing.cachedInputPerMillion,
          outputUsdPerMillion: slot.profile.model.pricing.outputPerMillion,
        },
      ]),
    ),
  };

  const entries = new Map([
    [pilotApprovalId, approval],
    [reconciliationRef, reconciliation],
  ]);
  const read = async (id) => {
    if (!entries.has(id)) throw new Error("Missing record");
    return globalThis.structuredClone(entries.get(id));
  };
  const records = {
    prepare: vi.fn(async () => {}),
    readApproval: vi.fn(read),
    readReconciliation: vi.fn(read),
    hashCostExport: vi.fn(async () => archiveSha256),
    write: vi.fn(async (record, _, options) => {
      expect(options).toEqual({ durable: true });
      if (entries.has(record.runId)) throw new Error("Already consumed");
      entries.set(record.runId, globalThis.structuredClone(record));
    }),
  };
  const send = vi.fn(async (url, init) => {
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(init.redirect).toBe("error");
    expect(init.headers.get("OpenAI-Project")).toBe(scope.project);
    expect(init.headers.get("OpenAI-Organization")).toBe(scope.organization);
    const request = JSON.parse(init.body);
    const workload =
      request.model === prepared.discovery.profile.modelId
        ? "discovery"
        : "artifact";
    expect(init.body).toBe(prepared[workload].body);
    expect(entries.has(pilotRecords[workload].marker)).toBe(true);
    return fixtureResponse(workload);
  });
  const run = (workload, signal = new globalThis.AbortController().signal) =>
    runReleasePilotSlot(
      { workload, apiKey: "fixture-secret", signal },
      { send, records, readCleanSource: () => sourceSha, ...identity },
    );
  return { approval, reconciliation, entries, records, send, run };
}

function fixtureResponse(workload, options = {}) {
  const currentTurn = prepared.discovery.context.data.currentTurn;
  const proposal = {
    newClaims: [
      {
        proposalRef: "proposal:verified",
        type: "fact",
        statement: "Procurement receives the supplier request.",
        confidence: 0.9,
        sourceTurnIds: [currentTurn.id],
        uncertainty: null,
      },
    ],
    confirmedClaimIds: [],
    newGaps: [],
    resolvedGaps: [],
    potentialContradictions: [],
    coverageUpdates: [],
    proposedNextAction: "continue",
    callerIntent: null,
    spokenResponse: "What happens next in the process?",
  };
  const artifact = scriptedArtifacts(artifactFixture("complete-process"));
  const synthesis = {
    ...artifact,
    document: {
      ...artifact.document,
      sections: artifact.document.sections.map((section) => ({
        ...section,
        uncertainty: null,
      })),
    },
    workflow: {
      ...artifact.workflow,
      edges: artifact.workflow.edges.map((edge) => ({
        ...edge,
        condition: null,
      })),
    },
  };
  const input = options.input ?? tokenCounts[workload];
  return globalThis.Response.json(
    {
      status: "completed",
      model: prepared[workload].profile.modelId,
      service_tier: options.tier ?? "default",
      output: [
        {
          type: "message",
          role: "assistant",
          content: [
            {
              type: "output_text",
              text: JSON.stringify(
                workload === "discovery" ? proposal : synthesis,
              ),
            },
          ],
        },
      ],
      usage: {
        input_tokens: input,
        output_tokens: 50,
        total_tokens: input + 50,
        input_tokens_details: {
          cached_tokens: 0,
          cache_write_tokens: options.writes ?? 0,
        },
        output_tokens_details: { reasoning_tokens: 0 },
      },
    },
    { headers: { "x-request-id": "req_fixture" } },
  );
}

describe("authorized release model pilot with scripted transport", () => {
  it("binds the reviewed envelopes and commits one synthetic result per slot", async () => {
    expect(prepared.discovery.requestSha256).toBe(
      "75dd3b64addeb506ce17c174cf24472b974c96babd90b6d01f2d4dc1b683941a",
    );
    expect(prepared.artifact.requestSha256).toBe(
      "e67a7befa8f035a0fa0bfe0183e0bbdeb6fa5e97694bf186e838f0449f490cde",
    );
    const { run, entries, send } = approvedCase();

    await expect(run("artifact")).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    await expect(run("discovery")).resolves.toMatchObject({
      outcome: "accepted",
      requests: 1,
      retries: 0,
    });
    await expect(run("artifact")).resolves.toMatchObject({
      outcome: "accepted",
      requests: 1,
      retries: 0,
    });
    expect(entries.get(pilotRecords.discovery.evidence)).toHaveProperty(
      "proposal",
    );
    expect(entries.get(pilotRecords.artifact.evidence).artifacts).toHaveLength(
      6,
    );
    expect(entries.get(pilotRecords.artifact.report)).toMatchObject({
      providerRequestId: "req_fixture",
      usage: { estimatedMicroUsd: 223.8 },
    });
    await expect(run("discovery")).rejects.toThrow("Already consumed");
    await expect(run("artifact")).rejects.toThrow("Already consumed");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("admits only one concurrent operator invocation for each slot", async () => {
    const { run, send } = approvedCase();
    for (const workload of ["discovery", "artifact"]) {
      const attempts = await Promise.allSettled([run(workload), run(workload)]);
      expect(
        attempts.filter((attempt) => attempt.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        attempts.filter((attempt) => attempt.status === "rejected"),
      ).toHaveLength(1);
      expect(
        attempts.find((attempt) => attempt.status === "fulfilled").value,
      ).toMatchObject({
        outcome: "accepted",
        requests: 1,
        retries: 0,
      });
    }
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["unauthorized", (fixture) => fixture.entries.delete(pilotApprovalId)],
    [
      "expired",
      (fixture) => {
        fixture.approval.expiresAtUtc = iso(-100);
      },
    ],
    [
      "changed request",
      (fixture) => {
        fixture.approval.slots.discovery.requestSha256 = "c".repeat(64);
      },
    ],
    [
      "oversized input",
      (fixture) => {
        fixture.approval.slots.discovery.exactInputTokens = 5001;
      },
    ],
    [
      "changed rate",
      (fixture) => {
        fixture.approval.slots.discovery.inputUsdPerMillion = 0.8;
      },
    ],
    [
      "changed slot reserve",
      (fixture) => {
        fixture.approval.slots.discovery.reserveUsd = "0.017000000";
      },
    ],
    [
      "wrong host",
      (fixture) => {
        fixture.approval.host = "different-host";
      },
    ],
    [
      "insufficient reserve",
      (fixture) => {
        fixture.reconciliation.otherCommitmentsUsd = "0.150000000";
        fixture.reconciliation.remainingBeforePilotUsd = "0.038523765";
        fixture.approval.reconciliationSha256 = pilotRecordDigest(
          fixture.reconciliation,
        );
      },
    ],
    [
      "unapproved posting risk",
      (fixture) => {
        fixture.reconciliation.posting = {
          mode: "pilot_risk_approved",
          evidenceRef: "test-evidence",
          ownerApprovalRef: "another-decision",
          exposureReserveUsd: "0.010000000",
        };
        fixture.reconciliation.remainingBeforePilotUsd = "0.177523765";
        fixture.approval.reconciliationSha256 = pilotRecordDigest(
          fixture.reconciliation,
        );
      },
    ],
    [
      "changed Cost archive",
      (fixture) => {
        fixture.records.hashCostExport.mockResolvedValue("f".repeat(64));
      },
    ],
  ])("blocks %s before consuming a slot or sending", async (_, change) => {
    const fixture = approvedCase();
    change(fixture);
    await expect(fixture.run("discovery")).rejects.toThrow();
    expect(fixture.entries.has(pilotRecords.discovery.marker)).toBe(false);
    expect(fixture.send).not.toHaveBeenCalled();
  });

  it.each(["approval", "reconciliation"])(
    "blocks changed %s after the durable claim",
    async (changed) => {
      const fixture = approvedCase();
      const write = fixture.records.write.getMockImplementation();
      fixture.records.write.mockImplementation(async (...args) => {
        await write(...args);
        if (args[0].runId !== pilotRecords.discovery.marker) return;
        if (changed === "approval") fixture.entries.delete(pilotApprovalId);
        else fixture.reconciliation.reviewRef = "changed-after-claim";
      });
      await expect(fixture.run("discovery")).resolves.toMatchObject({
        outcome: "stopped",
        requests: 0,
        retries: 0,
      });
      expect(fixture.entries.has(pilotRecords.discovery.marker)).toBe(true);
      expect(fixture.send).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["rate limit", async () => new globalThis.Response(null, { status: 429 })],
    [
      "thrown send",
      async () => {
        throw new Error("ambiguous send");
      },
    ],
    [
      "unexpected input count",
      async () =>
        fixtureResponse("discovery", { input: tokenCounts.discovery + 1 }),
    ],
    [
      "missing Standard receipt",
      async () => fixtureResponse("discovery", { tier: "auto" }),
    ],
  ])("never retries after %s", async (_, outcome) => {
    const fixture = approvedCase();
    fixture.send.mockImplementation(outcome);
    await expect(fixture.run("discovery")).resolves.toMatchObject({
      outcome: "stopped",
      requests: 1,
      retries: 0,
    });
    fixture.approval.ownerApprovalRef =
      "renewed-approval-does-not-reset-the-slot";
    await expect(fixture.run("discovery")).rejects.toThrow("Already consumed");
    await expect(fixture.run("artifact")).rejects.toThrow();
    expect(fixture.send).toHaveBeenCalledOnce();
  });

  it("stops after the observation deadline even if a response never settles", async () => {
    const fixture = approvedCase();
    const nativeTimeout = globalThis.AbortSignal.timeout.bind(
      globalThis.AbortSignal,
    );
    vi.spyOn(globalThis.AbortSignal, "timeout").mockImplementation(() =>
      nativeTimeout(15),
    );
    fixture.send.mockImplementation(() => new Promise(() => {}));
    await expect(fixture.run("discovery")).resolves.toMatchObject({
      outcome: "stopped",
      requests: 1,
      retries: 0,
    });
    await expect(fixture.run("discovery")).rejects.toThrow("Already consumed");
    expect(fixture.send).toHaveBeenCalledOnce();
  });

  it("rejects a Luna cache write and consumes the artifact slot", async () => {
    const fixture = approvedCase();
    await expect(fixture.run("discovery")).resolves.toMatchObject({
      outcome: "accepted",
    });
    fixture.send.mockResolvedValueOnce(
      fixtureResponse("artifact", { writes: 1 }),
    );
    await expect(fixture.run("artifact")).resolves.toMatchObject({
      outcome: "stopped",
      reason: "unverified_response",
      requests: 1,
      retries: 0,
    });
    await expect(fixture.run("artifact")).rejects.toThrow("Already consumed");
    expect(fixture.send).toHaveBeenCalledTimes(2);
    expect(fixture.entries.has(pilotRecords.artifact.evidence)).toBe(false);
  });

  it("keeps the attempt consumed after failure to retain evidence", async () => {
    const fixture = approvedCase();
    const write = fixture.records.write.getMockImplementation();
    fixture.records.write.mockImplementation(async (...args) => {
      if (args[0].runId === pilotRecords.discovery.evidence)
        throw new Error("storage unavailable");
      return write(...args);
    });
    await expect(fixture.run("discovery")).resolves.toMatchObject({
      outcome: "stopped",
      requests: 1,
    });
    await expect(fixture.run("discovery")).rejects.toThrow("Already consumed");
    await expect(fixture.run("artifact")).rejects.toThrow();
    expect(fixture.send).toHaveBeenCalledOnce();
  });
});
