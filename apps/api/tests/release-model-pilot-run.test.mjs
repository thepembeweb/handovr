import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { Buffer } from "node:buffer";
import { artifactFixture, scriptedArtifacts } from "./artifact-evaluation.js";
import { releasePilotAuthority } from "../scripts/release-model-pilot-authority.mjs";
import {
  pilotApprovalId,
  pilotAssignment,
  pilotRecordDigest,
  pilotRecords,
} from "../scripts/release-model-pilot-approval.mjs";
import {
  pilotSha256,
  prepareReleaseModelPilot,
} from "../scripts/release-model-pilot-fixtures.mjs";
import { runReleasePilotSlot } from "../scripts/release-model-pilot-run.mjs";

const sourceSha = "a".repeat(40);
const reconciliationRef = "47ac8ea2-f467-47a5-9ed9-305edcc77273";
const archiveRef = "451b8787-bbdb-4c0f-a80a-424967b20af2";
const scope = { organization: "org-fixture", project: "proj_fixture" };
const identity = { operator: "operator-fixture", host: "local-fixture" };
const instant = Date.parse("2026-12-12T03:00:00Z");
const iso = (delta) => new Date(instant + delta).toISOString();
const tokenCounts = { discovery: 1218, artifact: 1988 };
const reviewedRulesetUpdatedAt = "2026-12-12T02:55:00Z";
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

const repositoryApi = "https://api.github.com/repos/thepembeweb/handovr";
const refs = [
  "refs/tags/handovr-release-pilot-v1-discovery",
  "refs/tags/handovr-release-pilot-v1-artifact",
];

function sharedAuthority() {
  const claimed = new Map();
  const rule = {
    id: 42,
    source: "thepembeweb/handovr",
    source_type: "Repository",
    target: "tag",
    enforcement: "active",
    updated_at: reviewedRulesetUpdatedAt,
    bypass_actors: [],
    conditions: { ref_name: { include: refs, exclude: [] } },
    rules: [{ type: "deletion" }, { type: "update" }],
  };
  const send = vi.fn(async (url, request) => {
    expect(request.redirect).toBe("error");
    expect(request.cache).toBe("no-store");
    expect(request.headers.authorization).toBe("Bearer synthetic-authority");
    if (request.method === "GET") {
      expect(url).toBe(repositoryApi + "/rulesets/42");
      return globalThis.Response.json(rule);
    }
    expect(request.method).toBe("POST");
    expect(url).toBe(repositoryApi + "/git/refs");
    const { ref, sha } = JSON.parse(request.body);
    expect(refs).toContain(ref);
    expect(sha).toBe(sourceSha);
    if (claimed.has(ref)) return new globalThis.Response(null, { status: 422 });
    claimed.set(ref, sha);
    return globalThis.Response.json(
      { ref, object: { sha, type: "commit" } },
      { status: 201 },
    );
  });
  return {
    claimed,
    rule,
    send,
    authority: releasePilotAuthority({ token: "synthetic-authority", send }),
  };
}

function costCsv({
  project = scope.project,
  organization = scope.organization,
  amount = "4.4762350000000000000E-3",
  omitDay,
  duplicateDay,
} = {}) {
  const header =
    "start_time,end_time,start_time_iso,end_time_iso,amount_value,amount_currency,line_item,project_id,organization_id";
  const rows = [header];
  const start = Date.parse("2026-12-01T00:00:00Z");
  const dayMs = 86_400_000;
  for (let day = 0; day < 12; day++) {
    if (day === omitDay) continue;
    const from = start + day * dayMs;
    const to = from + dayMs;
    const interval = [
      from / 1000,
      to / 1000,
      new Date(from).toISOString().slice(0, 19),
      new Date(to).toISOString().slice(0, 19),
    ].join(",");
    const line =
      day === 0
        ? interval +
          "," +
          amount +
          ',usd,"model, input",' +
          project +
          "," +
          organization
        : day === 1
          ? interval +
            ',0E-6176,usd,"model, cached input",' +
            project +
            "," +
            organization
          : interval + ",,,,,";
    rows.push(line);
    if (day === duplicateDay) rows.push(line);
  }
  return Buffer.from("\ufeff" + rows.join("\r\n") + "\r\n");
}

function approvedCase({
  shared = sharedAuthority(),
  designation = identity,
} = {}) {
  const bytes = costCsv();
  const reconciliation = {
    runId: reconciliationRef,
    assignment: pilotAssignment,
    status: "independently_reviewed",
    reviewer: "reviewer-fixture",
    reviewRef: "reviewed-test-ledger",
    scope,
    archiveRef,
    archiveSha256: pilotSha256(bytes),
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
    sharedAuthority: {
      rulesetId: 42,
      rulesetUpdatedAtUtc: reviewedRulesetUpdatedAt,
      protectionReviewedAtUtc: iso(-120_000),
      protectionReviewRef: "test-tag-protection",
      noBypassReviewed: true,
    },
    exactSource: sourceSha,
    ...designation,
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
    readCostExport: vi.fn(async () => bytes),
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
      {
        send,
        records,
        authority: shared.authority,
        readCleanSource: () => sourceSha,
        ...designation,
      },
    );
  return { approval, reconciliation, entries, records, send, run, shared };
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
          confirmedThroughUtc: null,
          riskCoveredFromUtc: "2026-12-01T00:00:00Z",
          riskCoveredThroughUtc: iso(-600_000),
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
        fixture.records.readCostExport.mockResolvedValue(
          costCsv({ project: "proj_other" }),
        );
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

  it.each([
    ["Windows recovery with the local marker lost", identity],
    [
      "a reissued approval on a different operator host",
      { operator: "operator-two", host: "host-two" },
    ],
  ])("refuses a second provider call after %s", async (_, designation) => {
    const shared = sharedAuthority();
    const first = approvedCase({ shared });
    await expect(first.run("discovery")).resolves.toMatchObject({
      outcome: "accepted",
      requests: 1,
    });
    await expect(first.run("artifact")).resolves.toMatchObject({
      outcome: "accepted",
      requests: 1,
    });

    const recovered = approvedCase({ shared, designation });
    for (const [id, record] of first.entries) {
      if (
        [pilotRecords.discovery.report, pilotRecords.artifact.report].includes(
          id,
        )
      ) {
        recovered.entries.set(id, globalThis.structuredClone(record));
      }
    }
    // Copying the report is optional for discovery. The global tag owns the
    // slot even when the local marker disappeared during Windows recovery.
    await expect(recovered.run("discovery")).rejects.toThrow(
      "Already consumed",
    );
    expect(
      shared.send.mock.calls.filter(([, request]) => request.method === "POST"),
    ).toHaveLength(3);
    expect(recovered.send).not.toHaveBeenCalled();
    const samePlanHost = designation === identity;
    await expect(recovered.run("artifact")).rejects.toThrow(
      samePlanHost ? "Already consumed" : "accepted discovery result",
    );
    expect(recovered.send).not.toHaveBeenCalled();
    expect(shared.claimed.size).toBe(2);
  });

  it("never retries a shared claim whose successful response was lost", async () => {
    const shared = sharedAuthority();
    const post = shared.send.getMockImplementation();
    shared.send.mockImplementation(async (...args) => {
      const response = await post(...args);
      if (response.status === 201)
        throw new Error("uncertain authority response");
      return response;
    });
    const first = approvedCase({ shared });
    await expect(first.run("discovery")).resolves.toMatchObject({
      outcome: "stopped",
      reason: "shared_claim_unconfirmed",
      requests: 0,
      retries: 0,
    });
    expect(
      shared.send.mock.calls.filter(([, request]) => request.method === "POST"),
    ).toHaveLength(1);
    const next = approvedCase({ shared });
    await expect(next.run("discovery")).resolves.toMatchObject({
      outcome: "stopped",
      requests: 0,
      retries: 0,
    });
    expect(shared.claimed.size).toBe(1);
    expect(first.send).not.toHaveBeenCalled();
    expect(next.send).not.toHaveBeenCalled();
  });

  it.each([
    [
      "inactive",
      (rule) => {
        rule.enforcement = "disabled";
      },
    ],
    [
      "deletable",
      (rule) => {
        rule.rules = [{ type: "update" }];
      },
    ],
    [
      "bypassable",
      (rule) => {
        rule.bypass_actors = [{ actor_type: "RepositoryRole" }];
      },
    ],
    [
      "wrong scope",
      (rule) => {
        rule.conditions.ref_name.include = ["refs/tags/other"];
      },
    ],
    [
      "unversioned",
      (rule) => {
        delete rule.updated_at;
      },
    ],
  ])(
    "blocks an %s shared authority protection before a claim",
    async (_, change) => {
      const fixture = approvedCase();
      change(fixture.shared.rule);
      await expect(fixture.run("discovery")).resolves.toMatchObject({
        outcome: "stopped",
        reason: "shared_claim_unconfirmed",
        requests: 0,
        retries: 0,
      });
      expect(fixture.shared.send).toHaveBeenCalledOnce();
      expect(fixture.shared.send.mock.calls[0][1].method).toBe("GET");
      expect(fixture.send).not.toHaveBeenCalled();
    },
  );

  it("accepts the same fractional revision in UTC and with a GitHub offset", async () => {
    const fixture = approvedCase();
    fixture.approval.sharedAuthority.rulesetUpdatedAtUtc =
      "2026-12-12T02:55:00.464Z";
    fixture.approval.sharedAuthority.protectionReviewedAtUtc =
      "2026-12-12T02:55:01.000Z";
    fixture.shared.rule.updated_at = "2026-12-12T04:55:00.464000+02:00";
    delete fixture.shared.rule.bypass_actors;

    await expect(fixture.run("discovery")).resolves.toMatchObject({
      outcome: "accepted",
      requests: 1,
      retries: 0,
    });
    expect(
      fixture.shared.send.mock.calls.map(([, request]) => request.method),
    ).toEqual(["GET", "POST", "GET"]);
  });

  it("rejects a different fractional revision in the same second before claiming", async () => {
    const fixture = approvedCase();
    fixture.approval.sharedAuthority.rulesetUpdatedAtUtc =
      "2026-12-12T02:55:00.464Z";
    fixture.shared.rule.updated_at = "2026-12-12T04:55:00.465+02:00";
    delete fixture.shared.rule.bypass_actors;

    await expect(fixture.run("discovery")).resolves.toMatchObject({
      outcome: "stopped",
      reason: "shared_claim_unconfirmed",
      requests: 0,
      retries: 0,
    });
    expect(
      fixture.shared.send.mock.calls.map(([, request]) => request.method),
    ).toEqual(["GET"]);
    expect(fixture.send).not.toHaveBeenCalled();
  });

  it("blocks replay when a hidden bypass change could have removed a consumed tag", async () => {
    const shared = sharedAuthority();
    // Metadata-only ruleset access can legitimately omit the bypass list.
    delete shared.rule.bypass_actors;
    const first = approvedCase({ shared });
    await expect(first.run("discovery")).resolves.toMatchObject({
      outcome: "accepted",
      requests: 1,
      retries: 0,
    });

    // A subsequent admin edit retains the ruleset ID. Simulate the tag
    // disappearing and a second operator receiving the still-valid old pin.
    shared.rule.updated_at = iso(-180_000).replace(".000Z", "Z");
    expect(shared.claimed.delete(refs[0])).toBe(true);
    const recovered = approvedCase({
      shared,
      designation: { operator: "new-operator", host: "new-host" },
    });
    await expect(recovered.run("discovery")).resolves.toMatchObject({
      outcome: "stopped",
      reason: "shared_claim_unconfirmed",
      requests: 0,
      retries: 0,
    });
    expect(
      shared.send.mock.calls.filter(([, request]) => request.method === "POST"),
    ).toHaveLength(1);
    expect(recovered.send).not.toHaveBeenCalled();
  });

  it("rejects post-claim revision drift even within the same millisecond", async () => {
    const fixture = approvedCase();
    fixture.approval.sharedAuthority.rulesetUpdatedAtUtc =
      "2026-12-12T02:55:00.464000001Z";
    fixture.shared.rule.updated_at = "2026-12-12T04:55:00.464000001+02:00";
    const respond = fixture.shared.send.getMockImplementation();
    fixture.shared.send.mockImplementation(async (...args) => {
      const response = await respond(...args);
      if (response.status === 201) {
        fixture.shared.rule.updated_at = "2026-12-12T04:55:00.464000002+02:00";
        delete fixture.shared.rule.bypass_actors;
      }
      return response;
    });
    await expect(fixture.run("discovery")).resolves.toMatchObject({
      outcome: "stopped",
      reason: "admission_unavailable",
      requests: 0,
      retries: 0,
    });
    expect(
      fixture.shared.send.mock.calls.map(([, request]) => request.method),
    ).toEqual(["GET", "POST", "GET"]);
    expect(fixture.shared.claimed.size).toBe(1);
    expect(fixture.send).not.toHaveBeenCalled();
  });

  it("rejects an approval whose no-bypass review occurred during the ruleset revision second", async () => {
    const fixture = approvedCase();
    fixture.approval.sharedAuthority.rulesetUpdatedAtUtc =
      "2026-12-12T02:55:00.464Z";
    fixture.approval.sharedAuthority.protectionReviewedAtUtc = new Date(
      Date.parse(reviewedRulesetUpdatedAt) + 999,
    ).toISOString();
    await expect(fixture.run("discovery")).rejects.toThrow(
      "completed independent review",
    );
    expect(fixture.entries.has(pilotRecords.discovery.marker)).toBe(false);
    expect(fixture.shared.send).not.toHaveBeenCalled();
    expect(fixture.send).not.toHaveBeenCalled();
  });

  it("honors withdrawal after the shared claim", async () => {
    const fixture = approvedCase();
    const post = fixture.shared.send.getMockImplementation();
    fixture.shared.send.mockImplementation(async (...args) => {
      const created = await post(...args);
      if (created.status === 201) fixture.entries.delete(pilotApprovalId);
      return created;
    });
    await expect(fixture.run("discovery")).resolves.toMatchObject({
      outcome: "stopped",
      reason: "admission_unavailable",
      requests: 0,
      retries: 0,
    });
    expect(fixture.shared.claimed.size).toBe(1);
    expect(fixture.send).not.toHaveBeenCalled();
  });

  it.each([
    ["another project", { project: "proj_other" }],
    ["another organization", { organization: "org-other" }],
    ["a different posted amount", { amount: "0.244476235" }],
    ["an amount requiring rounding", { amount: "0.0044762351" }],
    ["a missing day", { omitDay: 2 }],
    ["a repeated line item", { duplicateDay: 0 }],
  ])("rejects a same-digest approved archive with %s", async (_, changes) => {
    const fixture = approvedCase();
    const csv = costCsv(changes);
    fixture.records.readCostExport.mockResolvedValue(csv);
    fixture.reconciliation.archiveSha256 = pilotSha256(csv);
    fixture.approval.reconciliationSha256 = pilotRecordDigest(
      fixture.reconciliation,
    );
    await expect(fixture.run("discovery")).rejects.toThrow(
      "CSV rows do not match",
    );
    expect(fixture.shared.send).not.toHaveBeenCalled();
    expect(fixture.entries.has(pilotRecords.discovery.marker)).toBe(false);
    expect(fixture.send).not.toHaveBeenCalled();
  });

  it("rejects an observation outside the final requested UTC export day", async () => {
    const fixture = approvedCase();
    fixture.reconciliation.observedAtUtc =
      fixture.reconciliation.reportingStartUtc;
    fixture.reconciliation.posting.cutoffUtc =
      fixture.reconciliation.reportingStartUtc;
    fixture.approval.reconciliationSha256 = pilotRecordDigest(
      fixture.reconciliation,
    );
    await expect(fixture.run("discovery")).rejects.toThrow("chronology");
    expect(fixture.shared.send).not.toHaveBeenCalled();
    expect(fixture.send).not.toHaveBeenCalled();
  });

  it("requires reconciled posting coverage through the original export observation", async () => {
    const fixture = approvedCase();
    fixture.reconciliation.posting.cutoffUtc =
      fixture.reconciliation.reportingStartUtc;
    fixture.approval.reconciliationSha256 = pilotRecordDigest(
      fixture.reconciliation,
    );
    await expect(fixture.run("discovery")).rejects.toThrow(
      "posting reconciliation is inconsistent",
    );
    expect(fixture.shared.send).not.toHaveBeenCalled();
    expect(fixture.send).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "checks explicit risk coverage with complete interval %s",
    async (complete) => {
      const fixture = approvedCase();
      fixture.reconciliation.posting = {
        mode: "pilot_risk_approved",
        evidenceRef: "test-unposted-window",
        ownerApprovalRef: "test-pilot-risk-approval",
        exposureReserveUsd: "0.010000000",
        confirmedThroughUtc: null,
        riskCoveredFromUtc: "2026-12-01T00:00:00Z",
        riskCoveredThroughUtc: complete ? iso(-600_000) : iso(-601_000),
      };
      fixture.reconciliation.remainingBeforePilotUsd = "0.177523765";
      fixture.approval.postingRiskApprovalRef = "test-pilot-risk-approval";
      fixture.approval.reconciliationSha256 = pilotRecordDigest(
        fixture.reconciliation,
      );
      if (complete) {
        await expect(fixture.run("discovery")).resolves.toMatchObject({
          outcome: "accepted",
          requests: 1,
        });
        expect(fixture.send).toHaveBeenCalledOnce();
      } else {
        await expect(fixture.run("discovery")).rejects.toThrow(
          "entire unresolved posting interval",
        );
        expect(fixture.shared.send).not.toHaveBeenCalled();
        expect(fixture.send).not.toHaveBeenCalled();
      }
    },
  );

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
