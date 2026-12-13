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
import { prepareQualification } from "../scripts/release-qualification-approval.mjs";
import { releaseQualificationAuthority } from "../scripts/release-model-pilot-authority.mjs";
import { pilotSha256 } from "../scripts/release-model-pilot-fixtures.mjs";
import { runQualification } from "../scripts/release-qualification-run.mjs";
import {
  localArtifactDatabase,
  localArtifactQualification,
} from "../scripts/release-qualification-artifact.mjs";
import { stageArtifactQualification } from "../scripts/release-qualification-fixture.mjs";

const source = "a".repeat(40);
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
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function sharedRef() {
  const refs = new Set();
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
      if (init.method === "GET") return globalThis.Response.json(rule);
      expect(url).toBe(
        "https://api.github.com/repos/thepembeweb/handovr/git/refs",
      );
      const { ref, sha } = JSON.parse(init.body);
      if (refs.has(ref)) return new globalThis.Response(null, { status: 422 });
      refs.add(ref);
      return globalThis.Response.json(
        { ref, object: { sha, type: "commit" } },
        { status: 201 },
      );
    },
  });
  return { refs, rule, authority };
}

function caseFor(
  workload,
  shared = sharedRef(),
  {
    foreignScope = false,
    badCount = false,
    pause = false,
    duplicateWorkerCall = false,
    realLocalWorker,
    approvedDatabase = "handovr_la02_qualification_test",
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
    },
    ...(workload === "m2" ? { localDatabase: approvedDatabase } : {}),
    confirmedAtUtc: time(-10000),
    startsAtUtc: time(-5000),
    endsAtUtc: time(300000),
  };
  const post = vi.fn();
  const records = {
    readApproval: async (id) =>
      id === slot.approvalId ? globalThis.structuredClone(approval) : undefined,
    readReconciliation: async (id) =>
      id === proof.runId ? globalThis.structuredClone(proof) : undefined,
    write: vi.fn(async () => {}),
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
    run: () =>
      runQualification(
        {
          workload,
          apiKey: "test-project-credential",
          signal: new globalThis.AbortController().signal,
        },
        {
          send,
          authority: shared.authority,
          records,
          readCleanSource: () => source,
          operator: "operator",
          host: "operator-host",
          async runArtifactWorker(fixture, model, database, signal) {
            if (realLocalWorker)
              return realLocalWorker(fixture, model, database, signal);
            expect(fixture).toBeDefined();
            expect(database).toBe(approvedDatabase);
            const calls = [model.generate(fixture.context, signal)];
            if (duplicateWorkerCall)
              calls.push(model.generate(fixture.context, signal));
            const [received] = await Promise.all(calls);
            return received.ok ? { scriptedWorker: true } : undefined;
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

  it("sends one request across concurrent M1 attempts and preserves the winning report", async () => {
    const shared = sharedRef();
    const m1 = caseFor("m1", shared);
    const settled = await Promise.allSettled([m1.run(), m1.run()]);
    expect(settled.map((x) => x.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect(m1.post).toHaveBeenCalledTimes(1);
    const ids = m1.records.write.mock.calls.map(([record]) => record.runId);
    expect(new Set(ids).size).toBe(2);
    expect(ids.filter((id) => id === slots.m1.reportId)).toHaveLength(1);
  });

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
    await expect(m1.run()).rejects.toThrow(/funding/);
    expect(shared.refs.size).toBe(0);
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
    const { database } = await stageArtifactQualification(testDatabaseUrl);
    const m2 = caseFor("m2", sharedRef(), {
      realLocalWorker: localArtifactQualification(testDatabaseUrl),
      approvedDatabase: database,
    });
    await expect(m2.run()).resolves.toMatchObject({
      status: "awaiting_independent_adjudication",
      submissions: 1,
    });
    expect(m2.post).toHaveBeenCalledTimes(1);
    const report = m2.records.write.mock.calls[0][0];
    expect(report.evidence.artifacts).toHaveLength(6);
  },
);
