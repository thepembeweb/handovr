import { generateKeyPairSync, sign } from "node:crypto";
import { Client } from "pg";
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
  prepareQualification,
  qualificationSigningBytes,
} from "../scripts/release-qualification-approval.mjs";
import { releaseQualificationAuthority } from "../scripts/release-model-pilot-authority.mjs";
import { pilotSha256 } from "../scripts/release-model-pilot-fixtures.mjs";
import { runQualification } from "../scripts/release-qualification-run.mjs";
import {
  localArtifactDatabase,
  localArtifactQualification,
} from "../scripts/release-qualification-artifact.mjs";
import { stageArtifactQualification } from "../scripts/release-qualification-fixture.mjs";

const source = "a".repeat(40);
const apiKey = "test-project-credential";
const owner = generateKeyPairSync("ed25519");
const reviewer = generateKeyPairSync("ed25519");
const signingPolicy = {
  owner: {
    name: "owner",
    publicKey: owner.publicKey.export({ type: "spki", format: "pem" }),
  },
  reviewer: {
    name: "independent",
    publicKey: reviewer.publicKey.export({ type: "spki", format: "pem" }),
  },
};
function signApproval(approval) {
  const bytes = qualificationSigningBytes(approval);
  approval.ownerSignature = sign(null, bytes, owner.privateKey).toString(
    "base64",
  );
  approval.reviewerSignature = sign(null, bytes, reviewer.privateKey).toString(
    "base64",
  );
}
const scope = { organization: "org-fixture", project: "proj_fixture" };
const scopeHeaders = {
  "openai-organization": scope.organization,
  "openai-project": scope.project,
};
const authTime = Date.parse("2026-12-13T18:00:00Z");
const time = (offset) => new Date(Date.now() + offset).toISOString();
const tagRevision = new Date(authTime - 60000).toISOString();
let slots;

beforeAll(async () => {
  slots = {
    m1: await prepareQualification("m1"),
    m2: await prepareQualification("m2"),
  };
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(authTime);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new Error("Network prohibited")),
  );
});

afterEach(() => {
  expect(globalThis.fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function sharedRef() {
  const refs = new Set();
  const remote = { source, uncertainClaim: false };
  const rule = {
    id: 42,
    source: "thepembeweb/handovr",
    source_type: "Repository",
    target: "tag",
    enforcement: "active",
    updated_at: tagRevision,
    bypass_actors: [],
    conditions: {
      ref_name: { include: [slots.m1.ref, slots.m2.ref], exclude: [] },
    },
    rules: [{ type: "update" }, { type: "deletion" }],
  };
  const authority = releaseQualificationAuthority({
    token: "test-repository-credential",
    send: async (url, init) => {
      if (
        init.method === "GET" &&
        url === "https://api.github.com/repos/thepembeweb/handovr"
      )
        return globalThis.Response.json({
          full_name: "thepembeweb/handovr",
          private: true,
        });
      if (init.method === "GET")
        return url.endsWith("/git/ref/heads/main")
          ? globalThis.Response.json({
              ref: "refs/heads/main",
              object: { sha: remote.source, type: "commit" },
            })
          : globalThis.Response.json(rule);
      expect(url).toBe(
        "https://api.github.com/repos/thepembeweb/handovr/git/refs",
      );
      const { ref, sha } = JSON.parse(init.body);
      if (refs.has(ref)) return new globalThis.Response(null, { status: 422 });
      refs.add(ref);
      if (remote.uncertainClaim) throw new Error("Scripted ambiguous claim");
      return globalThis.Response.json(
        { ref, object: { sha, type: "commit" } },
        { status: 201 },
      );
    },
  });
  return { refs, rule, authority, remote };
}

function caseFor(
  workload,
  shared = sharedRef(),
  {
    foreignScope = false,
    badCount = false,
    pause = false,
    duplicateWorkerCall = false,
    beforeProviderResponse = () => {},
    effectiveProviderAt,
    afterWorkerReceipt = () => {},
    workerMs = 1,
    realLocalWorker,
    approvedDatabase = "handovr_la02_qualification_test",
    endpointSha256 = "b".repeat(64),
    sourceCheck = () => source,
  } = {},
) {
  const slot = slots[workload];
  const proof = {
    runId: "47ac8ea2-f467-47a5-9ed9-305edcc77273",
    workload,
    scope,
    requestSha256: slot.requestSha256,
    exactInputTokens: slot.exactInputTokens,
    accountReviewRef: "project-review",
    countReceiptRef: "count-review",
    fundingReviewRef: "funding-review",
    reviewer: "independent",
    billingBasis: "global-standard",
    generationPermissionsVerified: true,
    requestsPerMinute: 5000,
    tokensPerMinute: 2000000,
    inputUsdPerMillion: slot.profile.model.pricing.uncachedInputPerMillion,
    cachedInputUsdPerMillion: slot.profile.model.pricing.cachedInputPerMillion,
    outputUsdPerMillion: slot.profile.model.pricing.outputPerMillion,
    existingOpenAiHoldUsd: "0.057000000",
    availableAfterHoldsAndCommitmentsUsd: "1.000000000",
    allocatedForThisWorkloadUsd: slot.maximumUsd,
    reviewedAtUtc: time(-50000),
    validUntilUtc: time(600000),
  };
  const approval = {
    assignment: "m6-j-001-la02-qualification",
    status: pause ? "draft" : "execution_confirmed",
    runId: slot.approvalId,
    workload,
    exactSource: source,
    requestSha256: slot.requestSha256,
    owner: "owner",
    claimRef: slot.ref,
    credentialSha256: pilotSha256(apiKey),
    ownerConfirmationRef: "owner-ack",
    independentReviewRef: "source-review",
    operator: "operator",
    host: "operator-host",
    reviewer: "independent",
    scope,
    exactInputTokens: slot.exactInputTokens,
    maximumUsd: slot.maximumUsd,
    maximumAttempts: 1,
    retries: 0,
    evidenceId: proof.runId,
    evidenceSha256: pilotSha256(JSON.stringify(proof)),
    ruleset: {
      rulesetId: 42,
      rulesetUpdatedAtUtc: tagRevision,
      reviewedAtUtc: time(-50000),
      reviewRef: "ref-review",
      noBypassReviewed: true,
      privateRepositoryEnforcementVerified: true,
      enforcementEvidenceRef: "test-enforcement-review",
    },
    ...(workload === "m2"
      ? {
          localArtifact: {
            database: approvedDatabase,
            endpointSha256,
            fixtureMarker: slot.fixtureMarker,
          },
        }
      : {}),
    confirmedAtUtc: time(-10000),
    startsAtUtc: time(-5000),
    endsAtUtc: time(300000),
  };
  signApproval(approval);
  const post = vi.fn();
  const retained = new Map();
  const records = {
    readApproval: async (id) =>
      id === slot.approvalId ? globalThis.structuredClone(approval) : undefined,
    readReconciliation: async (id) =>
      id === proof.runId ? globalThis.structuredClone(proof) : undefined,
    write: vi.fn(async (record) => {
      if (retained.has(record.runId))
        throw new Error("Local intent is already recorded");
      retained.set(record.runId, record);
    }),
  };
  const send = async (url, init) => {
    if (init.method === "GET") {
      expect(url).toBe(
        "https://api.openai.com/v1/models/" + slot.profile.modelId,
      );
      return globalThis.Response.json(
        { id: slot.profile.modelId },
        { headers: scopeHeaders },
      );
    }
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(init.body).toBe(slot.body);
    post();
    beforeProviderResponse();
    const count = slot.exactInputTokens + Number(badCount);
    const sourceTurn = slots.m1.context.data.currentTurn;
    const artifact = scriptedArtifacts(artifactFixture("complete-process"));
    const value =
      workload === "m1"
        ? {
            newClaims: [
              {
                proposalRef: "proposal:verified",
                type: "fact",
                statement: "Procurement receives the supplier request.",
                confidence: 0.9,
                sourceTurnIds: [sourceTurn.id],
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
          }
        : {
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
    return globalThis.Response.json(
      {
        status: "completed",
        model: slot.profile.modelId,
        service_tier: "default",
        output: [
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: JSON.stringify(value) }],
          },
        ],
        usage: {
          input_tokens: count,
          output_tokens: 50,
          total_tokens: count + 50,
          input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 },
          output_tokens_details: { reasoning_tokens: 0 },
        },
      },
      {
        headers: {
          ...scopeHeaders,
          ...(foreignScope ? { "openai-project": "proj_other" } : {}),
          "x-request-id": "req_fixture",
        },
      },
    );
  };
  return {
    post,
    records,
    proof,
    approval,
    retained,
    run: () =>
      runQualification(
        {
          workload,
          apiKey,
          signal: new globalThis.AbortController().signal,
        },
        {
          send,
          authority: shared.authority,
          records,
          readCleanSource: sourceCheck,
          signingPolicy,
          operator: "operator",
          host: "operator-host",
          artifactWorker: realLocalWorker ?? {
            preflight: async () => {},
            async run(fixture, model, target, signal) {
              expect(fixture).toBeDefined();
              expect(target.database).toBe(approvedDatabase);
              const calls = [
                model.generate(fixture.context, signal, effectiveProviderAt),
              ];
              if (duplicateWorkerCall)
                calls.push(model.generate(fixture.context, signal));
              const [received] = await Promise.all(calls);
              afterWorkerReceipt();
              return received.ok
                ? { artifacts: [], workerStatus: "succeeded", workerMs }
                : { workerStatus: "failed", workerMs };
            },
          },
        },
      ),
  };
}

describe("LA02 single-use workload paths", () => {
  it("keeps M2 independent of M1 and consumes a distinct exact ref for each", async () => {
    const shared = sharedRef();
    const m2 = caseFor("m2", shared);
    await expect(m2.run()).resolves.toMatchObject({
      status: "awaiting_independent_adjudication",
      submissions: 1,
    });
    const m1 = caseFor("m1", shared);
    await expect(m1.run()).resolves.toMatchObject({
      status: "awaiting_independent_adjudication",
      submissions: 1,
    });
    expect(shared.refs).toEqual(new Set([slots.m1.ref, slots.m2.ref]));
  });

  it.each(["m1", "m2"])(
    "sends one request across concurrent %s operators",
    async (workload) => {
      const shared = sharedRef();
      const caller = caseFor(workload, shared);
      const other = caseFor(workload, shared);
      const settled = await Promise.allSettled([caller.run(), other.run()]);
      expect(settled.map((x) => x.status).sort()).toEqual([
        "fulfilled",
        "rejected",
      ]);
      expect(caller.post.mock.calls.length + other.post.mock.calls.length).toBe(
        1,
      );
      expect(shared.refs.size).toBe(1);
      expect(
        [caller, other].filter((x) => x.retained.has(slots[workload].reportId)),
      ).toHaveLength(1);
    },
  );

  it("prevents concurrent provider submissions inside a single M2 worker", async () => {
    const m2 = caseFor("m2", sharedRef(), { duplicateWorkerCall: true });
    await m2.run();
    expect(m2.post).toHaveBeenCalledTimes(1);
  });

  it("keeps a draft from consuming a ref or initiating generation", async () => {
    const shared = sharedRef();
    const pending = caseFor("m1", shared, { pause: true });
    await expect(pending.run()).rejects.toThrow();
    expect(shared.refs.size).toBe(0);
    expect(pending.post).not.toHaveBeenCalled();
  });

  it.each([{ foreignScope: true }, { badCount: true }])(
    "stops after a billed-envelope mismatch without retry",
    async (options) => {
      const m2 = caseFor("m2", sharedRef(), options);
      await expect(m2.run()).resolves.toMatchObject({
        status: "stopped",
        submissions: 1,
      });
      await expect(m2.run()).rejects.toThrow();
      expect(m2.post).toHaveBeenCalledTimes(1);
    },
  );

  it("blocks stale or underfunded evidence before any shared claim", async () => {
    const shared = sharedRef();
    const m1 = caseFor("m1", shared);
    m1.proof.allocatedForThisWorkloadUsd = "0.001000000";
    m1.approval.evidenceSha256 = pilotSha256(JSON.stringify(m1.proof));
    signApproval(m1.approval);
    await expect(m1.run()).rejects.toThrow(/funding/);
    expect(shared.refs.size).toBe(0);
  });

  it.each([undefined, [{ actor_id: 42 }]])(
    "stops when the ruleset bypass list is hidden or nonempty",
    async (actors) => {
      const shared = sharedRef();
      shared.rule.bypass_actors = actors;
      const m1 = caseFor("m1", shared);
      await expect(m1.run()).rejects.toThrow(/protection/);
      expect(shared.refs.size).toBe(0);
      expect(m1.post).not.toHaveBeenCalled();
    },
  );

  it("stops before claiming if live GitHub main differs from the signed source", async () => {
    const shared = sharedRef();
    shared.remote.source = "c".repeat(40);
    const m1 = caseFor("m1", shared);
    await expect(m1.run()).rejects.toThrow(/GitHub main/);
    expect(shared.refs.size).toBe(0);
  });

  it("rejects a recomputed proof digest without both trusted signatures", async () => {
    const shared = sharedRef();
    const m2 = caseFor("m2", shared);
    m2.proof.fundingReviewRef = "modified";
    m2.approval.evidenceSha256 = pilotSha256(JSON.stringify(m2.proof));
    const bytes = qualificationSigningBytes(m2.approval);
    m2.approval.ownerSignature = sign(null, bytes, owner.privateKey).toString(
      "base64",
    );
    m2.approval.reviewerSignature = m2.approval.ownerSignature;
    await expect(m2.run()).rejects.toThrow(/signatures/);
    expect(shared.refs.size).toBe(0);
    expect(m2.post).not.toHaveBeenCalled();
  });

  it("requires the signed plan-enforcement attestation", async () => {
    const shared = sharedRef();
    const m2 = caseFor("m2", shared);
    m2.approval.ruleset.privateRepositoryEnforcementVerified = false;
    signApproval(m2.approval);
    await expect(m2.run()).rejects.toThrow();
    expect(shared.refs.size).toBe(0);
  });

  it("blocks a signed qualification for another credential", async () => {
    const shared = sharedRef();
    const m1 = caseFor("m1", shared);
    m1.approval.credentialSha256 = pilotSha256("different-credential");
    signApproval(m1.approval);
    await expect(m1.run()).rejects.toThrow(/scope/);
    expect(shared.refs.size).toBe(0);
  });

  it("preserves durable intent and refuses retry after an ambiguous shared claim", async () => {
    const shared = sharedRef();
    shared.remote.uncertainClaim = true;
    const m1 = caseFor("m1", shared);
    await expect(m1.run()).rejects.toThrow(/ambiguous/);
    expect(m1.retained.get(slots.m1.intentId)).toMatchObject({
      status: "preclaim_intent",
    });
    expect(
      [...m1.retained.values()].some(
        (record) => record.stage === "shared_claim_unconfirmed",
      ),
    ).toBe(true);
    await expect(m1.run()).rejects.toThrow(/already recorded/);
    const other = caseFor("m1", shared);
    await expect(other.run()).rejects.toThrow();
    expect(m1.post).not.toHaveBeenCalled();
    expect(other.post).not.toHaveBeenCalled();
  });

  it("does not claim after the signed window passes during remote checks", async () => {
    const shared = sharedRef();
    const claim = shared.authority.claim;
    shared.authority.claim = (...args) => {
      vi.setSystemTime(authTime + 300001);
      return claim(...args);
    };
    const m1 = caseFor("m1", shared);
    await expect(m1.run()).rejects.toThrow(/window/);
    expect(shared.refs.size).toBe(0);
    expect(m1.post).not.toHaveBeenCalled();
  });

  it.each(["wall", "monotonic"])(
    "does not POST when the %s cutoff passes during the final synchronous source check",
    async (clock) => {
      const shared = sharedRef();
      const monotonic = vi
        .spyOn(globalThis.performance, "now")
        .mockReturnValue(100);
      let sourceReads = 0;
      const m1 = caseFor("m1", shared, {
        sourceCheck() {
          // Starts, preflights, claim guards and post-claim recheck use six reads.
          // The next read is inside the final provider transport check.
          if (++sourceReads === 7) {
            if (clock === "wall") vi.setSystemTime(authTime + 300001);
            else monotonic.mockReturnValue(6700);
          }
          return source;
        },
      });
      await expect(m1.run()).resolves.toMatchObject({
        status: "stopped",
        submissions: 0,
      });
      expect(sourceReads).toBe(7);
      expect(shared.refs.size).toBe(1);
      expect(m1.post).not.toHaveBeenCalled();
    },
  );

  it("fails before any shared claim if the local M2 target cannot preflight", async () => {
    const shared = sharedRef();
    const m2 = caseFor("m2", shared, {
      realLocalWorker: {
        preflight: async () => {
          throw new Error("M2 local fixture differs");
        },
        run: vi.fn(),
      },
    });
    await expect(m2.run()).rejects.toThrow(/local fixture/);
    expect(shared.refs.size).toBe(0);
    expect(m2.post).not.toHaveBeenCalled();
  });

  it("rejects a different loopback port for the same approved database before connecting", () => {
    const { database, endpointSha256 } = localArtifactDatabase(
      "postgres://postgres@127.0.0.1:5432/handovr_la02_qualification_test",
    );
    expect(() =>
      localArtifactDatabase(
        "postgres://postgres@127.0.0.1:5433/handovr_la02_qualification_test",
        { database, endpointSha256 },
      ),
    ).toThrow(/endpoint/);
  });

  it("binds pg to the same explicit port used in the reviewed fingerprint", async () => {
    vi.stubEnv("PGPORT", "55432");
    const target = localArtifactDatabase(
      "postgres://postgres@127.0.0.1/handovr_la02_qualification_test",
    );
    const explicit = localArtifactDatabase(
      "postgres://postgres@127.0.0.1:5432/handovr_la02_qualification_test",
    );
    try {
      expect(target.endpointSha256).toBe(explicit.endpointSha256);
      const client = new Client({
        connectionString: target.pool.options.connectionString,
      });
      expect(client.port).toBe(5432);
    } finally {
      vi.unstubAllEnvs();
      await Promise.all([target.pool.end(), explicit.pool.end()]);
    }
  });

  it("blocks an M2 POST when the worker's effective provider window is already closed", async () => {
    vi.spyOn(globalThis.performance, "now").mockReturnValue(100);
    const m2 = caseFor("m2", sharedRef(), { effectiveProviderAt: 100 });
    await expect(m2.run()).resolves.toMatchObject({
      status: "stopped",
      submissions: 0,
    });
    expect(m2.post).not.toHaveBeenCalled();
  });

  it("rejects a late M2 provider receipt even when the worker and total windows are open", async () => {
    const clock = vi.spyOn(globalThis.performance, "now").mockReturnValue(100);
    const m2 = caseFor("m2", sharedRef(), {
      effectiveProviderAt: 300,
      beforeProviderResponse: () => clock.mockReturnValue(301),
    });
    await expect(m2.run()).resolves.toMatchObject({
      status: "stopped",
      submissions: 1,
    });
    expect(m2.retained.get(slots.m2.reportId)).toMatchObject({
      stage: "provider_deadline_exceeded",
    });
    expect(m2.post).toHaveBeenCalledTimes(1);
  });

  it("stops when the M2 worker exceeds its limit within the overall window", async () => {
    const m2 = caseFor("m2", sharedRef(), { workerMs: 115001 });
    await expect(m2.run()).resolves.toMatchObject({
      status: "stopped",
      submissions: 1,
    });
    expect(m2.retained.get(slots.m2.reportId)).toMatchObject({
      stage: "artifact_worker_deadline_exceeded",
    });
  });

  it("stops when M2 publication readback returns past the signed wall-clock cutoff", async () => {
    const m2 = caseFor("m2", sharedRef(), {
      afterWorkerReceipt: () => vi.setSystemTime(authTime + 300001),
    });
    await expect(m2.run()).resolves.toMatchObject({
      status: "stopped",
      submissions: 1,
    });
    expect(m2.retained.get(slots.m2.reportId)).toMatchObject({
      stage: "workload_deadline_exceeded",
    });
  });

  it("rejects hosted or redirected PostgreSQL endpoints", () => {
    expect(() =>
      localArtifactDatabase("postgres://owner@production.example/handovr_prod"),
    ).toThrow(/loopback/);
    expect(() =>
      localArtifactDatabase(
        "postgres://owner@127.0.0.1/handovr_test?host=production.example",
      ),
    ).toThrow(/loopback/);
  });
});

const testDatabaseUrl =
  globalThis.process.env.HANDOVR_LA02_ARTIFACT_TEST_DATABASE_URL;
it.skipIf(!testDatabaseUrl)(
  "commits the six artifacts through the real worker from the exact counted M2 fixture",
  async () => {
    vi.setSystemTime(vi.getRealSystemTime());
    const { database, endpointSha256 } =
      await stageArtifactQualification(testDatabaseUrl);
    const m2 = caseFor("m2", sharedRef(), {
      realLocalWorker: localArtifactQualification(testDatabaseUrl),
      approvedDatabase: database,
      endpointSha256,
    });
    await expect(m2.run()).resolves.toMatchObject({
      status: "awaiting_independent_adjudication",
      submissions: 1,
    });
    expect(m2.post).toHaveBeenCalledTimes(1);
    const report = m2.retained.get(slots.m2.reportId);
    expect(report.evidence.artifacts).toHaveLength(6);
    expect(report).toMatchObject({
      receipt: { reportedServiceTier: "default", cacheWriteTokens: 0 },
      worker: {
        completion: { attempt: 1, artifactCount: 6 },
        workerMs: expect.any(Number),
        readbackMs: expect.any(Number),
      },
      providerMs: expect.any(Number),
    });
  },
);
