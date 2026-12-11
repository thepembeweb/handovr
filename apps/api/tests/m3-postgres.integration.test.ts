import { randomUUID } from "node:crypto";
import { on, once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { Pool, type PoolClient, type QueryResult } from "pg";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import {
  artifactSchema,
  legacyDiscoveryProfile,
  legacyOpenAiModel,
  lunaArtifactProfile,
  lunaDiscoveryProfile,
  type AnalyzeTurnResult,
  type KnowledgeClaim,
  type Artifact,
} from "@handovr/contracts";
import {
  businessProcessDiscoveryProfile,
  prepareValidatedTurnChanges,
  type OperationResult,
} from "@handovr/discovery";
import {
  discoveryAbort,
  type DiscoveryAnalysisModel,
  type DiscoveryObservation,
  type DiscoveryOutcome,
  type DiscoveryQuestion,
  type DiscoveryTurnRequest,
} from "@handovr/discovery/runtime";
import { buildApp } from "../src/app.js";
import { createDurableVoiceDiscovery } from "../src/discovery/durable-runtime.js";
import { openAiDiscoveryModel } from "../src/discovery/model-adapter.js";
import { openAiArtifactModel } from "../src/discovery/artifact-model-adapter.js";
import { PostgresGenerationJobs } from "../src/discovery/generation-jobs.js";
import {
  issueArtifactBatch,
  type PreparedArtifactBatch,
} from "../src/discovery/artifact-batch-authority.js";
import { generateOneArtifactJob } from "../src/discovery/artifact-worker.js";
import {
  buildArtifactContext,
  type ArtifactContext,
  type ArtifactGenerationModel,
} from "../src/discovery/artifact-context.js";
import {
  artifactKinds,
  emptyArtifactSynthesis,
  prepareArtifactBatch,
} from "../src/discovery/artifact-preparation.js";
import {
  addGenerationDispatch,
  generationDispatchPath,
} from "../src/discovery/generation-dispatch.js";
import { PostgresDiscoveryRepository } from "../src/discovery/postgres-adapter.js";
import { readQuestionControl } from "../src/discovery/questions.js";
import {
  PostgresParticipants,
  PostgresProjects,
  readKnowledge,
} from "../src/discovery/records.js";
import { deleteProject } from "../src/discovery/retention.js";
import { readDiscoveryTrace } from "../src/discovery/telemetry.js";
import {
  PostgresArtifacts,
  PostgresClaimReview,
} from "../src/discovery/review.js";
import { acceptEvidence } from "../src/voice/evidence.js";
import { migrateDatabase, migrateVoice } from "../src/voice/operators.js";
import {
  openVoicePool,
  VoiceCommitUnconfirmed,
} from "../src/voice/postgres.js";
import {
  canonicalStreamUrl,
  normalizeRelayEvent,
} from "../src/voice/protocol.js";
import { VoiceStore, type Session } from "../src/voice/store.js";
import {
  config,
  origin,
  setup,
  sid,
  signature,
  signedForm,
} from "./voice-fixtures.js";

import { HistoricalM3GenerationFixtures } from "./historical-m3-generation-fixtures.js";

const url = process.env.M1_TEST_DATABASE_URL;
const run = url ? describe : describe.skip;
const signal = () => new AbortController().signal;
const at = () => new Date().toISOString();
const statement = "Finance approves each supplier before activation.";
const emptyKnowledge = {
  discovery: undefined,
  claims: [],
  gaps: [],
  contradictions: [],
};
type InterviewScope = Pick<Session, "projectId" | "interviewId">;
const bind = ({ projectId, interviewId }: InterviewScope) => [
  projectId,
  interviewId,
];
const actor = (projectId: string) => ({
  userId: "user:integration-reviewer",
  role: "knowledge_manager" as const,
  projectIds: [projectId],
});

function value<T>(result: OperationResult<T>): T {
  if (!result.ok) throw new Error("Expected success, received " + result.code);
  return result.value;
}
function proposal(id: string): AnalyzeTurnResult {
  return {
    newClaims: [
      {
        proposalRef: "proposal:finance",
        type: "business_rule",
        statement,
        sourceTurnIds: [id],
        confidence: 0.85,
      },
    ],
    confirmedClaimIds: [],
    potentialContradictions: [],
    newGaps: [
      {
        dimensionId: "exceptions",
        description: "Emergency approval path is unknown.",
        followUpQuestion: "Who approves an emergency supplier?",
        suggestedPriority: "critical",
        relatedClaimRefs: ["proposal:finance"],
      },
    ],
    resolvedGaps: [],
    coverageUpdates: [
      { dimensionId: "rules", state: "addressed", evidenceTurnIds: [id] },
    ],
    proposedNextAction: "ask_follow_up",
    spokenResponse: "Who approves an emergency supplier?",
  };
}

function setupFault(
  pool: Pool,
  after: (sql: string, result: QueryResult) => void,
) {
  let restore: (() => void) | undefined;
  pool.once("acquire", (client: PoolClient) => {
    const original = client.query;
    const query = original.bind(client) as (
      text: string,
      values?: unknown[],
    ) => Promise<QueryResult>;
    // Run the real driver statement and intercept its acknowledgement.
    client.query = (async (sql: string, values?: unknown[]) => {
      const result = await query(sql, values);
      after(sql, result);
      return result;
    }) as PoolClient["query"];
    restore = () => {
      client.query = original;
    };
  });
  return () => restore?.();
}

run("M3 disposable PostgreSQL persistence", () => {
  let admin: Pool;
  let pool: Pool;
  let second: Pool;
  let databaseUrl: string;
  let cleanup: () => Promise<void>;
  let voice: VoiceStore;
  let discovery: PostgresDiscoveryRepository;
  let remote: PostgresDiscoveryRepository;
  const timings = new Map<string, number[]>();
  async function measure<T>(name: string, work: () => Promise<T>) {
    const start = performance.now();
    try {
      return await work();
    } finally {
      const samples = timings.get(name) ?? [];
      samples.push(performance.now() - start);
      timings.set(name, samples);
    }
  }

  async function database() {
    const target = new URL(url!);
    const name = "handovr_m1_m3_" + randomUUID().replaceAll("-", "");
    await admin.query("CREATE DATABASE " + name);
    target.pathname = "/" + name;
    const local = openVoicePool(target.toString());
    return {
      pool: local,
      url: target.toString(),
      async close() {
        await local.end();
        await admin.query("DROP DATABASE " + name);
      },
    };
  }

  beforeAll(async () => {
    const target = new URL(url!);
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
      !/^\/handovr_m1(?:_\w+)?$/.test(target.pathname)
    )
      throw new Error("M3 requires a disposable local PostgreSQL test server");
    admin = openVoicePool(target.toString());
    const local = await database();
    cleanup = local.close;
    pool = local.pool;
    databaseUrl = local.url;
    second = openVoicePool(databaseUrl);
    await Promise.all([migrateDatabase(pool), migrateDatabase(second)]);
    voice = new VoiceStore(pool, config.INVITATION_VERIFIER_SECRET, 5, true);
    discovery = new PostgresDiscoveryRepository(pool);
    remote = new PostgresDiscoveryRepository(second);
  }, 15000);

  afterAll(async () => {
    if (process.env.M3_TIMING === "1") {
      const summary = [...timings].map(([operation, values]) => {
        const sorted = [...values].sort((a, b) => a - b);
        return {
          operation,
          samples: sorted.length,
          medianMs: Number(sorted[Math.floor(sorted.length / 2)]!.toFixed(2)),
        };
      });
      console.info(JSON.stringify({ localhostPostgresTiming: summary }));
    }
    await second?.end();
    await cleanup?.();
    await admin?.end();
  }, 15000);

  async function invite(store = voice, accept = true) {
    const invitation = await store.createSyntheticInterview(1800, 900, 1800);
    const call = sid();
    const initial = await store.inbound(call);
    if (initial.kind !== "initial") throw new Error("Missing initial step");
    const admission = await store.admit(call, initial.step, invitation.code);
    if (admission.kind !== "consent") throw new Error("Missing consent step");
    await store.consent(call, admission.step, accept);
    return { invitation, call, step: admission.step };
  }

  async function session(store = voice) {
    const { call, step } = await invite(store);
    const active = await store.start(call, sid("VX"), step, () => 120);
    if (!active) throw new Error("Session did not start");
    return active;
  }

  async function admit(
    active: Session,
    sequence = 2,
    text = statement,
    assistantEventId?: string,
  ) {
    const frame = normalizeRelayEvent(active, sequence, at(), {
      type: "prompt",
      voicePrompt: text,
      last: true,
      lang: "en-US",
    });
    if (frame?.type !== "final_transcript")
      throw new Error("Expected a final transcript");
    const receipt = acceptEvidence(active, frame);
    if (!receipt) throw new Error("Invalid test receipt");
    expect(
      await voice.persistAcceptedEvidence(
        active,
        [receipt],
        () => true,
        undefined,
        assistantEventId,
      ),
    ).toEqual([receipt.eventId]);
    const turnId = await discovery.findCommittedTurnId(
      active,
      receipt.eventId,
      signal(),
    );
    if (!turnId) throw new Error("Missing canonical turn");
    return {
      projectId: active.projectId,
      interviewId: active.interviewId,
      sessionId: active.sessionSid,
      turnId,
      idempotencyKey: receipt.eventId,
      expectedInterviewRevision: active.revision,
    };
  }

  async function reserve(input: DiscoveryTurnRequest) {
    const result = value(
      await measure("operation reservation", () =>
        discovery.reserve(input, signal()),
      ),
    );
    if (result.kind !== "acquired")
      throw new Error("Reservation was not acquired");
    return result.request;
  }

  async function prepare(
    input: DiscoveryTurnRequest,
    analysis = proposal(input.turnId),
  ) {
    const { context } = value(
      await measure("authority load", () =>
        discovery.loadTurn(input, signal()),
      ),
    );
    return prepareValidatedTurnChanges(analysis, context, {
      now: at,
      generateId: (prefix) => prefix + ":" + randomUUID(),
    });
  }

  async function apply(input: DiscoveryTurnRequest) {
    const ticket = await reserve(input);
    const command = await prepare(ticket);
    const result = await measure("turn application", () =>
      discovery.applyTurnChanges(command, ticket, signal()),
    );
    if (!result.ok) throw new Error("Application failed: " + result.code);
    return result.value;
  }

  async function readyJob(active: InterviewScope) {
    const {
      rows: [job],
    } = await pool.query<{ id: string }>(
      "UPDATE handovr_m1.generation_jobs SET available_at=clock_timestamp()-interval '1 second' WHERE project_id=$1 AND interview_id=$2 RETURNING id",
      bind(active),
    );
    if (!job) throw new Error("Terminal handoff is missing");
    return job.id;
  }

  const lease = (jobId: string, leaseToken: string = randomUUID()) => ({
    jobId,
    type: "generate_artifacts" as const,
    leaseOwner: "local-worker",
    leaseToken,
    now: at(),
    leaseExpiresAt: new Date(Date.now() + 60000).toISOString(),
  });
  function m4Model(
    callback?: ArtifactGenerationModel["generate"],
  ): ArtifactGenerationModel {
    return {
      modelId: "scripted-m4-integration",
      generate:
        callback ??
        (async (context) => ({
          ok: true,
          proposal: m4Proposal(context),
          usage: { inputTokens: 80, outputTokens: 30 },
        })),
    };
  }

  function m4Proposal(context: ArtifactContext) {
    const claims = (
      JSON.parse(context.json) as {
        eligibleClaims: { id: string; statement: string }[];
      }
    ).eligibleClaims;
    const proposal = emptyArtifactSynthesis();
    if (claims.length)
      proposal.document.sections = claims.map(({ id, statement }) => ({
        content: statement,
        support: "direct",
        sourceClaimIds: [id],
      }));
    return proposal;
  }

  async function m4Source() {
    const active = await session();
    const input = await admit(active);
    // Exercise the accepted discovery runtime against a real durable repository.
    const engine = createDurableVoiceDiscovery(pool, config, {
      modelId: "scripted-m4-discovery",
      async analyzeTurn() {
        return { ok: true, value: proposal(input.turnId) };
      },
    });
    await engine(
      { session: active, eventId: input.idempotencyKey },
      {
        signal: signal(),
        questions: [],
        requestsRemaining: 4,
        consecutiveFailures: 0,
      },
    );
    const stored = await dbClaims(active);
    expect(stored).toHaveLength(1);
    await voice.end(active.callSid, "completed", "completed", active);
    const id = await readyJob(active);
    return { active, claim: stored[0]!, id, candidate: { ...active, id } };
  }

  async function dbClaims(active: Session): Promise<KnowledgeClaim[]> {
    const { rows } = await pool.query<{ payload: KnowledgeClaim }>(
      "SELECT payload FROM handovr_m1.claims WHERE project_id=$1 AND interview_id=$2 ORDER BY id",
      bind(active),
    );
    return rows.map(({ payload }) => payload);
  }

  async function m4Review(
    active: Session,
    claim: KnowledgeClaim,
    action: "approve" | "reject",
  ) {
    const reviewer = actor(active.projectId);
    return value(
      await new PostgresClaimReview(second).reviewAndInvalidate({
        projectId: active.projectId,
        interviewId: active.interviewId,
        claimId: claim.id,
        expectedRevision: claim.revision,
        reviewer,
        action: {
          action,
          targetId: claim.id,
          expectedRevision: claim.revision,
          reviewerId: reviewer.userId,
          timestamp: at(),
        },
      }),
    );
  }

  async function m4Artifacts(active: Session) {
    return (
      await second.query<{ payload: unknown }>(
        "SELECT payload FROM handovr_m1.artifacts WHERE project_id=$1 AND interview_id=$2 ORDER BY kind, version",
        bind(active),
      )
    ).rows.map(({ payload }) => artifactSchema.parse(payload));
  }

  it("publishes all six M4 artifacts once through two independent dispatch workers", async () => {
    const { active, claim, candidate, id } = await m4Source();
    const base = m4Model();
    const generate = vi.fn(base.generate);
    const results = await Promise.all(
      [pool, second].map((connection) =>
        generateOneArtifactJob(connection, { ...base, generate }, candidate),
      ),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([
      "idle",
      "succeeded",
    ]);
    expect(generate).toHaveBeenCalledTimes(1);
    const output = await m4Artifacts(active);
    expect(output.map(({ type }) => type).sort()).toEqual(
      [...artifactKinds].sort(),
    );
    const document = output.find(({ type }) => type === "knowledge_document")!;
    expect(document).toMatchObject({
      version: 1,
      reviewStatus: "draft",
      generation: { source: { jobId: id, reviewRevision: 0 } },
      claimEvidence: [
        {
          claimId: claim.id,
          claimRevision: 0,
          reviewStatus: "draft",
          sourceTurnIds: claim.sourceTurnIds,
        },
      ],
    });
    expect(
      value(await new PostgresArtifacts(second).find(active, document.id)).id,
    ).toBe(document.id);
    expect(
      output.find(({ type }) => type === "interview_summary"),
    ).toMatchObject({
      transcript: [
        {
          id: claim.sourceTurnIds[0],
          text: statement,
          role: "user",
          finalTranscript: true,
        },
      ],
    });
    expect(
      await new PostgresGenerationJobs(second, active).readExecution(id),
    ).toMatchObject([
      {
        status: "succeeded",
        trace: {
          providerResponse: "confirmed",
          actualInvocations: 1,
          usage: "known",
          inputTokens: 80,
          outputTokens: 30,
          artifacts: 6,
          publication: "committed",
        },
      },
    ]);
  });

  it.each([
    [
      "mismatched model",
      legacyOpenAiModel,
      30,
      "invalid_output",
      "mismatch",
      "valid",
      "unresolved",
    ],
    [
      "invalid receipt",
      "gpt-6-luna",
      -1,
      "invalid_output",
      "exact_match",
      "invalid",
      "unresolved",
    ],
    [
      "unexpected cache write",
      "gpt-6-luna",
      30,
      "invalid_output",
      "exact_match",
      "valid",
      "unresolved",
    ],
    [
      "unsupported evidence",
      "gpt-6-luna",
      30,
      "invalid_evidence",
      "exact_match",
      "valid",
      "profile_rates",
    ],
  ] as const)(
    "persists provider accounting without publishing artifacts for %s",
    async (
      kind,
      model,
      outputTokens,
      outcome,
      modelIdentity,
      usageReceipt,
      pricingAttribution,
    ) => {
      const { active, candidate, id } = await m4Source();
      const transport = vi.fn<typeof fetch>(async (_url, init) => {
        const request = JSON.parse(String(init?.body)) as {
          input: [{ content: string }];
        };
        const json = request.input[0].content;
        const proposal = m4Proposal({ json, bytes: Buffer.byteLength(json) });
        const wire = {
          ...proposal,
          document: {
            ...proposal.document,
            sections: proposal.document.sections.map((section) => ({
              ...section,
              uncertainty: null,
              ...(kind === "unsupported evidence"
                ? { sourceClaimIds: ["claim:not-in-source"] }
                : {}),
            })),
          },
        };
        return Response.json({
          status: "completed",
          model,
          service_tier: "default",
          usage: {
            input_tokens: 80,
            output_tokens: outputTokens,
            total_tokens: 80 + outputTokens,
            input_tokens_details: {
              cached_tokens: 0,
              cache_write_tokens: kind === "unexpected cache write" ? 5 : 0,
            },
            output_tokens_details: { reasoning_tokens: 0 },
          },
          output: [
            {
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text: JSON.stringify(wire) }],
            },
          ],
        });
      });
      const adapter = openAiArtifactModel(
        { apiKey: "synthetic", profile: lunaArtifactProfile },
        transport,
      );
      expect(await generateOneArtifactJob(pool, adapter, candidate)).toEqual({
        status: "failed",
      });
      expect(await m4Artifacts(active)).toEqual([]);
      expect(transport).toHaveBeenCalledOnce();
      const [attempt] = await new PostgresGenerationJobs(
        second,
        active,
      ).readExecution(id);
      expect(attempt?.trace).toMatchObject({
        model: "gpt-6-luna",
        modelProfileId: lunaArtifactProfile,
        returnedModelId: model,
        modelIdentity,
        usageReceipt,
        pricingAttribution,
        outcome,
        actualInvocations: 1,
        providerResponse: "confirmed",
      });
      if (usageReceipt === "valid")
        expect(attempt?.trace).toMatchObject({
          inputTokens: 80,
          outputTokens: 30,
        });
      else expect(attempt?.trace.inputTokens).toBeUndefined();
      if (pricingAttribution === "profile_rates")
        expect(attempt?.trace.estimatedMicroUsd).toBe(23);
      else expect(attempt?.trace.estimatedMicroUsd).toBeUndefined();
    },
  );

  it("rejects unknown and historical factual support and leaves actionable failure traces", async () => {
    const { active, claim, candidate, id } = await m4Source();
    const model = m4Model(async (context) => {
      const proposal = m4Proposal(context);
      proposal.document.sections[0]!.sourceClaimIds = ["claim:not-in-source"];
      return { ok: true, proposal };
    });
    expect(await generateOneArtifactJob(pool, model, candidate)).toEqual({
      status: "failed",
    });
    expect(await m4Artifacts(active)).toEqual([]);
    expect(
      await new PostgresGenerationJobs(second, active).readExecution(id),
    ).toMatchObject([
      {
        trace: { outcome: "invalid_evidence", validation: "failed" },
      },
    ]);
    await m4Review(active, claim, "reject");
    const replacement = (
      await second.query<{ id: string }>(
        "SELECT id FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2 AND status='pending'",
        bind(active),
      )
    ).rows[0]!;
    await second.query(
      "UPDATE handovr_m1.generation_jobs SET available_at=clock_timestamp() WHERE id=$1",
      [replacement.id],
    );
    const generate = vi.fn(model.generate);
    expect(
      await generateOneArtifactJob(
        pool,
        { ...model, generate },
        { ...active, id: replacement.id },
      ),
    ).toEqual({ status: "succeeded" });
    expect(generate).not.toHaveBeenCalled();
    const output = await m4Artifacts(active);
    expect(
      output.flatMap(({ claimDependencies }) => claimDependencies),
    ).toEqual([]);
    expect(
      output.find(({ type }) => type === "knowledge_gap_report"),
    ).toMatchObject({
      details: {
        historicalDependencies: [
          { claimId: claim.id, eligibility: "rejected" },
        ],
      },
    });
  });

  it.each(["review", "withdrawal"] as const)(
    "fences active M4 publication after %s",
    async (change) => {
      const { active, claim, candidate, id } = await m4Source();
      let start!: () => void;
      let cancelled!: () => void;
      const started = new Promise<void>((resolve) => {
        start = resolve;
      });
      const aborted = new Promise<void>((resolve) => {
        cancelled = resolve;
      });
      const model = m4Model(
        (context, signal) =>
          new Promise((resolve) => {
            signal.addEventListener(
              "abort",
              () => {
                cancelled();
                resolve({ ok: true, proposal: m4Proposal(context) });
              },
              { once: true },
            );
            start();
          }),
      );
      const running = generateOneArtifactJob(pool, model, candidate);
      await Promise.race([
        started,
        running.then(() => {
          throw new Error("M4 model did not start");
        }),
      ]);
      if (change === "review") await m4Review(active, claim, "approve");
      else await voice.withdrawConsent(active, 5);
      await aborted;
      expect(await running).toEqual({ status: "authority_lost" });
      expect(await m4Artifacts(active)).toEqual([]);
      expect(
        (
          await second.query(
            "SELECT status,failure FROM handovr_m1.generation_jobs WHERE id=$1",
            [id],
          )
        ).rows,
      ).toEqual([
        {
          status: "cancelled",
          failure: change === "review" ? "source_changed" : "withdrawn",
        },
      ]);
      expect(
        (
          await second.query(
            "SELECT trace FROM handovr_m1.generation_job_attempts WHERE job_id=$1",
            [id],
          )
        ).rows,
      ).toMatchObject([{ trace: { actualInvocations: 1, usage: "unknown" } }]);
    },
  );

  it("reconciles a real M4 COMMIT with a lost acknowledgement without repeating inference", async () => {
    const { active, id, candidate } = await m4Source();
    let lost = false;
    // Pin the fault only to the connection that submits the artifact INSERT.
    const injectFault = (client: PoolClient) => {
      let publishing = false;
      const original = client.query;
      const query = original.bind(client) as (
        sql: string,
        values?: unknown[],
      ) => Promise<QueryResult>;
      client.query = (async (sql: string, values?: unknown[]) => {
        if (sql === "COMMIT" || sql === "ROLLBACK") client.query = original;
        const result = await query(sql, values);
        if (sql.includes("INSERT INTO handovr_m1.artifacts")) publishing = true;
        if (sql === "COMMIT" && publishing && !lost) {
          lost = true;
          throw new Error("Synthetic lost acknowledgement after real commit");
        }
        return result;
      }) as PoolClient["query"];
      // The wrapper restores itself at transaction settlement.
    };
    pool.on("acquire", injectFault);
    const base = m4Model();
    const generate = vi.fn(base.generate);
    try {
      expect(
        await generateOneArtifactJob(pool, { ...base, generate }, candidate),
      ).toEqual({ status: "succeeded" });
    } finally {
      pool.off("acquire", injectFault);
    }
    expect(lost).toBe(true);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(await m4Artifacts(active)).toHaveLength(6);
    expect(
      await new PostgresGenerationJobs(second, active).readExecution(id),
    ).toMatchObject([
      {
        trace: { reconciliation: "confirmed", publication: "committed" },
      },
    ]);
  });

  it("makes only the bounded retries for confirmed throttling and preserves unknown usage", async () => {
    const { active, id, candidate } = await m4Source();
    const generate = vi
      .fn<ArtifactGenerationModel["generate"]>()
      .mockResolvedValue({
        ok: false,
        code: "rate_limit",
        responseConfirmed: true,
      });
    for (const status of ["retry_scheduled", "retry_scheduled", "failed"]) {
      expect(
        await generateOneArtifactJob(
          pool,
          { modelId: "scripted", generate },
          candidate,
        ),
      ).toEqual({ status });
      await pool.query(
        "UPDATE handovr_m1.generation_jobs SET available_at=clock_timestamp() WHERE id=$1",
        [id],
      );
    }
    expect(generate).toHaveBeenCalledTimes(3);
    expect(await m4Artifacts(active)).toEqual([]);
    const trace = await new PostgresGenerationJobs(
      second,
      active,
    ).readExecution(id);
    expect(trace).toHaveLength(3);
    expect(
      trace.every(
        ({ trace }) =>
          trace.outcome === "rate_limit" && trace.usage === "unknown",
      ),
    ).toBe(true);
  });

  it("rolls back every artifact and dependency when the final publication write fails", async () => {
    const { active, id, candidate } = await m4Source();
    let injected = false;
    const intercept = (client: PoolClient) => {
      const original = client.query;
      const query = original.bind(client) as (
        sql: string,
        values?: unknown[],
      ) => Promise<QueryResult>;
      client.query = (async (sql: string, values?: unknown[]) => {
        if (sql === "COMMIT" || sql === "ROLLBACK") client.query = original;
        const result = await query(sql, values);
        if (sql.includes("SET status = 'succeeded'") && !injected) {
          injected = true;
          throw new Error(
            "Synthetic failure after writes in publication transaction",
          );
        }
        return result;
      }) as PoolClient["query"];
    };
    pool.on("acquire", intercept);
    try {
      expect(await generateOneArtifactJob(pool, m4Model(), candidate)).toEqual({
        status: "failed",
      });
    } finally {
      pool.off("acquire", intercept);
    }
    expect(injected).toBe(true);
    expect(await m4Artifacts(active)).toEqual([]);
    expect(
      (
        await second.query(
          "SELECT 1 FROM handovr_m1.artifact_claims WHERE project_id=$1 AND interview_id=$2",
          bind(active),
        )
      ).rowCount,
    ).toBe(0);
    expect(
      await new PostgresGenerationJobs(second, active).readExecution(id),
    ).toMatchObject([
      {
        status: "failed",
        trace: { publication: "rejected", outcome: "persistence_failure" },
      },
    ]);
  });

  it("admits only issued, canonical M4 publications against the current qualified PostgreSQL snapshot", async () => {
    const active = await session();
    const statements = [
      "Finance verification happens before SAP duplicate checking.",
      "For emergency suppliers only, Finance and Procurement must approve.",
      "Emergency approval expires after 30 days.",
      "An older instruction says emergency approval expires after 60 days.",
    ];
    const input = await admit(
      active,
      2,
      statements.join(" ") + " I don't know who enforces expiry.",
    );
    const engine = createDurableVoiceDiscovery(pool, config, {
      modelId: "scripted-m4-r01",
      async analyzeTurn() {
        return {
          ok: true,
          value: {
            ...proposal(input.turnId),
            newClaims: statements.map((statement, index) => ({
              proposalRef: "proposal:r01_" + index,
              statement,
              sourceTurnIds: [input.turnId],
              confidence: 0.8,
              type: index === 0 ? "process_step" : "business_rule",
            })),
            newGaps: [
              {
                dimensionId: "ownership",
                description: "Expiry ownership is unknown.",
                followUpQuestion:
                  "Who verifies that emergency approval has expired?",
                suggestedPriority: "critical",
                relatedClaimRefs: ["proposal:r01_2"],
              },
            ],
            potentialContradictions: [
              {
                description: "Accounts differ about expiry.",
                claimRefs: ["proposal:r01_2", "proposal:r01_3"],
              },
            ],
          },
        };
      },
    });
    await engine(
      { session: active, eventId: input.idempotencyKey },
      {
        signal: signal(),
        questions: [],
        requestsRemaining: 4,
        consecutiveFailures: 0,
      },
    );
    await admit(active, 3, "I still do not know who enforces expiry.");
    await voice.end(active.callSid, "completed", "completed", active);
    const rejected = (await dbClaims(active)).find(
      ({ statement }) => statement === statements[3],
    )!;
    expect(rejected).toBeDefined();
    await m4Review(active, rejected, "reject");
    const {
      rows: [job],
    } = await pool.query<{ id: string }>(
      "UPDATE handovr_m1.generation_jobs SET available_at=clock_timestamp() WHERE project_id=$1 AND interview_id=$2 AND status='pending' RETURNING id",
      bind(active),
    );
    if (!job) throw new Error("Missing refreshed generation job");
    const worker = new PostgresGenerationJobs(pool, active);
    const ticket = lease(job.id);
    value(await worker.claim(ticket));
    const source = value(await worker.loadInput(job.id, ticket.leaseToken));
    const finish = completion(job.id, ticket.leaseToken);
    expect(source.turns).toHaveLength(2);
    expect(source.gaps).toMatchObject([
      { followUpQuestion: "Who verifies that emergency approval has expired?" },
    ]);
    expect(source.contradictions).toMatchObject([
      {
        generationDisposition: "historical_support_changed",
        resolutionStatus: "open",
      },
    ]);
    const ordering = source.claims.find(
      ({ statement }) => statement === statements[0],
    )!;
    const rule = source.claims.find(
      ({ statement }) => statement === statements[1],
    )!;
    const draft = emptyArtifactSynthesis();
    draft.document.sections = [
      { content: rule.statement, support: "direct", sourceClaimIds: [rule.id] },
    ];
    draft.rules.rules = [
      {
        id: "rule:emergency",
        conditions: ["For emergency suppliers only"],
        obligation: "Finance and Procurement must approve",
        thresholds: [],
        exceptions: [],
        executable: false,
        support: "direct",
        sourceClaimIds: [rule.id],
      },
    ];
    draft.workflow.nodes = [
      {
        id: "node:finance",
        label: "Finance verification",
        kind: "activity",
        support: "direct",
        sourceClaimIds: [ordering.id],
      },
      {
        id: "node:sap",
        label: "SAP duplicate checking",
        kind: "activity",
        support: "direct",
        sourceClaimIds: [ordering.id],
      },
    ];
    draft.workflow.edges = [
      {
        id: "edge:both",
        from: "node:finance",
        to: "node:sap",
        support: "direct",
        sourceClaimIds: [ordering.id],
      },
    ];
    draft.graph.nodes = draft.workflow.nodes.map(
      ({ id, label, sourceClaimIds, support }) => ({
        id,
        label,
        sourceClaimIds,
        support,
        kind: "activity",
      }),
    );
    draft.graph.edges = [
      {
        id: "edge:order",
        from: "node:finance",
        to: "node:sap",
        relation: "precedes",
        label: "precedes",
        support: "direct",
        sourceClaimIds: [ordering.id],
      },
    ];

    const unsafeOrder = structuredClone(draft);
    unsafeOrder.workflow.edges[0] = {
      ...unsafeOrder.workflow.edges[0]!,
      from: "node:sap",
      to: "node:finance",
    };
    expect(issueArtifactBatch(source, unsafeOrder, at())).toEqual({
      ok: false,
      code: "invalid_graph",
    });
    const unsafeUnknown = structuredClone(draft);
    unsafeUnknown.rules.rules[0] = {
      ...unsafeUnknown.rules.rules[0]!,
      support: "unknown",
      sourceClaimIds: [],
      obligation: "The CFO must approve all suppliers.",
    };
    expect(issueArtifactBatch(source, unsafeUnknown, at())).toEqual({
      ok: false,
      code: "invalid_rule",
    });
    const broadened = structuredClone(draft);
    broadened.rules.rules[0]!.conditions = ["All suppliers"];
    expect(issueArtifactBatch(source, broadened, at())).toEqual({
      ok: false,
      code: "invalid_rule",
    });

    const generatedAt = at();
    const preview = prepareArtifactBatch(
      source,
      draft,
      generatedAt,
      "scripted",
    );
    if (!preview.ok) throw new Error(preview.code);
    const forged = (edit: (batch: Artifact[]) => void) => {
      const copy = structuredClone(preview.value);
      edit(copy);
      return copy as unknown as PreparedArtifactBatch;
    };
    const rawTranscripts = (batch: Artifact[]) => {
      const transcript = batch.find(
        (item) => item.type === "interview_summary",
      )?.transcript;
      if (!transcript) throw new Error("Missing fixture transcript");
      return transcript;
    };
    const attacks = [
      forged((batch) => {
        batch[5] = structuredClone(batch[0]!);
      }),
      forged((batch) => {
        batch[0]!.id = "artifact:forged";
      }),
      forged((batch) => {
        batch[0]!.version = 2;
      }),
      forged((batch) => {
        batch[0]!.reviewStatus = "reviewed";
      }),
      forged((batch) => {
        batch[0]!.staleness = { stale: true };
      }),
      forged((batch) => {
        rawTranscripts(batch)[0]!.text = "Altered eligible transcript";
      }),
      forged((batch) => {
        rawTranscripts(batch).pop();
      }),
      forged((batch) => {
        rawTranscripts(batch).push({
          ...rawTranscripts(batch)[0]!,
          id: "turn:fabricated",
          sequence: 99,
        });
      }),
      forged((batch) => {
        rawTranscripts(batch).reverse();
      }),
      forged((batch) => {
        (rawTranscripts(batch)[0] as { role: string }).role = "assistant";
      }),
      forged((batch) => {
        batch.find((item) => item.type === "knowledge_gap_report")!.gapIds = [];
      }),
      forged((batch) => {
        batch.find(
          (item) => item.type === "knowledge_gap_report",
        )!.details!.gaps[0]!.generationDisposition = "supported_resolution";
      }),
      forged((batch) => {
        batch.find(
          (item) => item.type === "knowledge_gap_report",
        )!.details!.contradictions[0]!.competingDependencies = [];
      }),
      forged((batch) => {
        batch[0]!.claimEvidence![0]!.sourceTurnIds = ["turn:fabricated"];
      }),
      forged((batch) => {
        batch[0]!.claimEvidence![0]!.claimRevision = 42;
      }),
      forged((batch) => {
        batch[0]!.claimDependencies[0]!.claimId = rejected.id;
      }),
      forged((batch) => {
        batch[0]!.generation.source!.historicalCoverage = 100;
      }),
      forged((batch) => {
        batch[0]!.generation.source!.historicalCompletion = {
          disposition: "sufficient",
          unresolvedCriticalGapIds: [],
          unresolvedContradictionIds: [],
          exhaustedObjectiveKeys: [],
        };
      }),
      forged((batch) => {
        batch[0]!.generation.source!.limitations = [];
      }),
    ];
    for (const fabricated of attacks)
      expect(await worker.complete(finish, fabricated)).toEqual({
        ok: false,
        code: "invalid_state",
      });
    const legacyArtifact = structuredClone(preview.value[0]!);
    delete legacyArtifact.generation.source;
    const legacy = new HistoricalM3GenerationFixtures(pool, active);
    expect(await legacy.publishFixture(finish, [legacyArtifact])).toEqual({
      ok: false,
      code: "invalid_state",
    });
    expect(await m4Artifacts(active)).toEqual([]);

    // Even a genuine receipt prepared from a reconstructed source must agree
    // with the canonical source inside the transaction.
    const falseSource = structuredClone(source);
    falseSource.turns[0]!.text = "Altered eligible transcript.";
    falseSource.historicalCoverage = 100;
    const badReceipt = issueArtifactBatch(
      falseSource,
      draft,
      generatedAt,
      "scripted",
    );
    if (!badReceipt.ok) throw new Error(badReceipt.code);
    expect(await worker.complete(finish, badReceipt.value)).toEqual({
      ok: false,
      code: "invalid_state",
    });
    expect(await m4Artifacts(active)).toEqual([]);

    const batch = issueArtifactBatch(source, draft, generatedAt, "scripted");
    if (!batch.ok) throw new Error(batch.code);
    expect(Object.isFrozen(batch.value)).toBe(true);
    const conflicting = issueArtifactBatch(
      source,
      draft,
      new Date(Date.parse(generatedAt) + 1).toISOString(),
      "scripted",
    );
    if (!conflicting.ok) throw new Error(conflicting.code);
    draft.document.sections[0]!.content = "Mutated after issuance";
    let publishing = false;
    const restore = interceptGenerationSql(pool, async (sql, submit) => {
      const result = await submit();
      if (sql.includes("INSERT INTO handovr_m1.artifacts")) publishing = true;
      if (sql === "COMMIT" && publishing)
        throw new Error("Synthetic lost publication acknowledgement");
      return result;
    });
    try {
      expect(await worker.complete(finish, batch.value)).toEqual({
        ok: false,
        code: "commit_unconfirmed",
      });
    } finally {
      restore();
    }
    expect(await worker.reconcileCompletion(finish, batch.value)).toEqual({
      ok: true,
      value: "committed",
    });
    expect(value(await worker.complete(finish, batch.value)).status).toBe(
      "succeeded",
    );
    expect(await worker.complete(finish, conflicting.value)).toEqual({
      ok: false,
      code: "duplicate",
    });
    expect(await worker.reconcileCompletion(finish, batch.value)).toEqual({
      ok: true,
      value: "committed",
    });
    const stored = await m4Artifacts(active);
    expect(stored).toHaveLength(6);
    expect(
      stored.find((item) => item.type === "knowledge_document"),
    ).toMatchObject({
      sections: [{ content: rule.statement }],
      version: 1,
      reviewStatus: "draft",
      claimEvidence: [
        {
          claimId: rule.id,
          reviewStatus: "draft",
          sourceTurnIds: rule.sourceTurnIds,
        },
      ],
    });
    expect(
      stored.find((item) => item.type === "process_workflow"),
    ).toMatchObject({ edges: [{ support: "direct" }] });
    expect(
      stored.find((item) => item.type === "interview_summary")?.transcript,
    ).toEqual(source.turns);

    await m4Review(active, rule, "approve");
    expect(await worker.complete(finish, batch.value)).toEqual({
      ok: false,
      code: "lease_lost",
    });
    const requirement = (await worker.listRegenerationRequirements())[0]!;
    expect(requirement).toMatchObject({
      previous_job_id: job.id,
      status: "awaiting_authorization",
    });
    await vi.waitFor(
      async () => {
        const { rows } = await second.query<{ ready: boolean }>(
          "SELECT available_at <= clock_timestamp() AS ready FROM handovr_m1.generation_sources WHERE project_id=$1 AND interview_id=$2",
          bind(active),
        );
        expect(rows[0]?.ready).toBe(true);
      },
      { timeout: 7000, interval: 50 },
    );
    const { jobId: replacement } = value(
      await worker.authorizeRegeneration({
        actor: actor(active.projectId),
        discoveryRevision: requirement.discovery_revision,
        reviewRevision: requirement.review_revision,
        sourceSequence: requirement.source_sequence,
        previousJobId: job.id,
      }),
    );
    draft.document.sections[0]!.content = rule.statement;
    const regenerated = m4Model(async () => ({ ok: true, proposal: draft }));
    expect(
      await generateOneArtifactJob(pool, regenerated, {
        ...active,
        id: replacement,
      }),
    ).toEqual({ status: "succeeded" });
    const history = value(
      await new PostgresArtifacts(second).history(active, "knowledge_document"),
    );
    expect(history).toMatchObject([
      {
        version: 2,
        reviewStatus: "draft",
        claimEvidence: [
          { claimId: rule.id, claimRevision: 1, reviewStatus: "approved" },
        ],
      },
      {
        version: 1,
        reviewStatus: "stale",
        claimEvidence: [
          { claimId: rule.id, claimRevision: 0, reviewStatus: "draft" },
        ],
      },
    ]);
    expect(await m4Artifacts(active)).toHaveLength(12);
  }, 15000);

  it.each(["expired lease", "review", "withdrawal"] as const)(
    "rejects issued batches after %s",
    async (event) => {
      const { active, claim, id } = await m4Source();
      const worker = new PostgresGenerationJobs(pool, active);
      const ticket = lease(id);
      value(await worker.claim(ticket));
      const source = value(await worker.loadInput(id, ticket.leaseToken));
      const context = buildArtifactContext(source);
      if (!context.ok) throw new Error(context.code);
      const batch = issueArtifactBatch(source, m4Proposal(context.value), at());
      if (!batch.ok) throw new Error(batch.code);
      if (event === "review") await m4Review(active, claim, "approve");
      else if (event === "withdrawal") await voice.withdrawConsent(active, 5);
      else
        await second.query(
          "UPDATE handovr_m1.generation_jobs SET lease_until=clock_timestamp() WHERE id=$1",
          [id],
        );
      expect(
        await worker.complete(completion(id, ticket.leaseToken), batch.value),
      ).toEqual({ ok: false, code: "lease_lost" });
      expect(await m4Artifacts(active)).toEqual([]);
    },
  );

  function interceptGenerationSql(
    target: Pool,
    intercept: (
      sql: string,
      submit: () => Promise<QueryResult>,
    ) => Promise<QueryResult>,
  ) {
    const originals = new Map<PoolClient, PoolClient["query"]>();
    const acquire = (client: PoolClient) => {
      const original = client.query;
      originals.set(client, original);
      const direct = original.bind(client) as (
        sql: string,
        bind?: unknown[],
      ) => Promise<QueryResult>;
      client.query = ((sql: string, bind?: unknown[]) => {
        if (sql === "COMMIT" || sql === "ROLLBACK") {
          originals.delete(client);
          client.query = original;
        }
        return intercept(sql, () => direct(sql, bind));
      }) as PoolClient["query"];
    };
    target.on("acquire", acquire);
    return () => {
      target.off("acquire", acquire);
      for (const [client, query] of originals) client.query = query;
    };
  }

  it("bounds both pooled checkout and job selection by the same worker and platform limits", async () => {
    const { candidate } = await m4Source();
    const model = m4Model();
    const generate = vi.fn(model.generate);
    const blocked = new Pool({
      connectionString: databaseUrl,
      max: 1,
      connectionTimeoutMillis: 2500,
    });
    const connection = await blocked.connect();
    try {
      expect(
        await generateOneArtifactJob(
          blocked,
          { ...model, generate },
          undefined,
          {
            deadlineMs: 120,
            platformAt: performance.now() + 5060,
          },
        ),
      ).toEqual({ status: "budget_exhausted" });
    } finally {
      connection.release();
      await blocked.end();
    }
    let selected = false;
    const restore = interceptGenerationSql(pool, async (sql, submit) => {
      const result = await submit();
      if (sql.includes("AS ready")) {
        selected = true;
        await delay(1500, undefined, { ref: false });
      }
      return result;
    });
    try {
      expect(
        await generateOneArtifactJob(pool, { ...model, generate }, undefined, {
          deadlineMs: 180,
        }),
      ).toEqual({ status: "budget_exhausted" });
    } finally {
      restore();
    }
    expect(selected).toBe(true);
    expect(generate).not.toHaveBeenCalled();
    expect(
      (
        await second.query(
          "SELECT attempt,status FROM handovr_m1.generation_jobs WHERE id=$1",
          [candidate.id],
        )
      ).rows,
    ).toEqual([{ attempt: 0, status: "pending" }]);
  });

  it("covers delayed claim and source reads before any provider admission", async () => {
    const model = m4Model();
    const generate = vi.fn(model.generate);
    const initial = await m4Source();
    const held = await second.connect();
    try {
      await held.query("BEGIN");
      await held.query(
        "SELECT id FROM handovr_m1.interviews WHERE project_id=$1 AND id=$2 FOR UPDATE",
        bind(initial.active),
      );
      expect(
        await generateOneArtifactJob(
          pool,
          { ...model, generate },
          initial.candidate,
          { deadlineMs: 120 },
        ),
      ).toEqual({ status: "budget_exhausted" });
    } finally {
      await held.query("ROLLBACK");
      held.release();
    }
    let delayed = false;
    const restore = interceptGenerationSql(pool, async (sql, submit) => {
      const result = await submit();
      if (sql.includes("SELECT name, creator_id")) {
        delayed = true;
        await delay(1500, undefined, { ref: false });
      }
      return result;
    });
    try {
      expect(
        await generateOneArtifactJob(
          pool,
          { ...model, generate },
          initial.candidate,
          { deadlineMs: 230 },
        ),
      ).toEqual({ status: "budget_exhausted" });
    } finally {
      restore();
    }
    expect(delayed).toBe(true);
    expect(generate).not.toHaveBeenCalled();
    expect(
      await new PostgresGenerationJobs(second, initial.active).readExecution(
        initial.id,
      ),
    ).toMatchObject([{ status: "leased", invocation_entered_at: null }]);
  });

  it("preserves the completion reserve and distinguishes admission from adapter entry", async () => {
    const first = await m4Source();
    const base = m4Model();
    const generate = vi.fn(base.generate);
    expect(
      await generateOneArtifactJob(
        pool,
        { ...base, generate },
        first.candidate,
        { deadlineMs: 8500 },
      ),
    ).toEqual({ status: "failed" });
    expect(
      await new PostgresGenerationJobs(second, first.active).readExecution(
        first.id,
      ),
    ).toMatchObject([
      {
        invocation_entered_at: null,
        trace: { outcome: "budget_exhausted", actualInvocations: 0 },
      },
    ]);

    const secondSource = await m4Source();
    let reserved = false;
    const restore = interceptGenerationSql(pool, async (sql, submit) => {
      const result = await submit();
      if (sql.includes("SET invocation_entered_at=")) reserved = true;
      if (sql === "COMMIT" && reserved) {
        reserved = false;
        await delay(2000, undefined, { ref: false });
      }
      return result;
    });
    try {
      expect(
        await generateOneArtifactJob(
          pool,
          { ...base, generate },
          secondSource.candidate,
          { deadlineMs: 16600 },
        ),
      ).toEqual({ status: "failed" });
    } finally {
      restore();
    }
    const [attempt] = await new PostgresGenerationJobs(
      second,
      secondSource.active,
    ).readExecution(secondSource.id);
    expect(attempt?.invocation_entered_at).toBeInstanceOf(Date);
    expect(attempt?.trace.actualInvocations ?? 0).toBe(0);
    expect(generate).not.toHaveBeenCalled();
  }, 8000);

  it("cancels a non-cooperative adapter at the bounded provider deadline", async () => {
    const { active, id, candidate } = await m4Source();
    let providerSignal: AbortSignal | undefined;
    const model = m4Model((_context, signal) => {
      providerSignal = signal;
      return new Promise(() => undefined);
    });
    expect(
      await generateOneArtifactJob(pool, model, candidate, {
        providerMs: 1100,
      }),
    ).toEqual({ status: "failed" });
    expect(providerSignal?.aborted).toBe(true);
    expect(
      await new PostgresGenerationJobs(second, active).readExecution(id),
    ).toMatchObject([
      { trace: { outcome: "timeout", actualInvocations: 1, usage: "unknown" } },
    ]);
    expect(await m4Artifacts(active)).toEqual([]);
  });

  it("cancels a slow authority read before publication and bounds supplemental telemetry", async () => {
    const { active, id, candidate } = await m4Source();
    let entered = false;
    let monitorRead!: () => void;
    const watched = new Promise<void>((resolve) => {
      monitorRead = resolve;
    });
    const restore = interceptGenerationSql(pool, async (sql, submit) => {
      const result = await submit();
      if (entered && sql.includes("AS closed_at_text")) {
        entered = false;
        monitorRead();
        await delay(2200, undefined, { ref: false });
      }
      if (sql.includes("SET trace=trace || CASE"))
        await delay(2000, undefined, { ref: false });
      return result;
    });
    try {
      const model = m4Model(async (context) => {
        entered = true;
        await watched;
        return { ok: true, proposal: m4Proposal(context) };
      });
      const started = performance.now();
      expect(
        await generateOneArtifactJob(pool, model, candidate, {
          providerMs: 3900,
        }),
      ).toEqual({ status: "succeeded" });
      expect(performance.now() - started).toBeLessThan(3750);
    } finally {
      restore();
    }
    expect(await m4Artifacts(active)).toHaveLength(6);
    expect(
      await new PostgresGenerationJobs(second, active).readExecution(id),
    ).toMatchObject([
      { status: "succeeded", trace: { publication: "committed" } },
    ]);
  }, 7500);

  it("fences a publication lock wait at the remaining absolute deadline", async () => {
    const { active, id } = await m4Source();
    const jobs = new PostgresGenerationJobs(pool, active);
    const ticket = lease(id);
    value(await jobs.claim(ticket));
    const source = value(await jobs.loadInput(id, ticket.leaseToken));
    const context = buildArtifactContext(source);
    if (!context.ok) throw new Error(context.code);
    const batch = issueArtifactBatch(source, m4Proposal(context.value), at());
    if (!batch.ok) throw new Error(batch.code);
    const blocker = await second.connect();
    try {
      await blocker.query("BEGIN");
      await blocker.query(
        "SELECT id FROM handovr_m1.interviews WHERE id=$1 FOR UPDATE",
        [active.interviewId],
      );
      expect(
        await jobs.complete(completion(id, ticket.leaseToken), batch.value, {
          at: performance.now() + 125,
        }),
      ).toEqual({ ok: false, code: "budget_exhausted" });
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
    }
    expect(await m4Artifacts(active)).toEqual([]);
  });

  it("reports a delayed COMMIT as uncertain when the absolute deadline prevents reconciliation or replay", async () => {
    const active = await session();
    await admit(active);
    await voice.end(active.callSid, "completed", "completed", active);
    const id = await readyJob(active);
    let finalWrite = false;
    const restore = interceptGenerationSql(pool, async (sql, submit) => {
      const result = await submit();
      if (sql.includes("INSERT INTO handovr_m1.artifacts")) finalWrite = true;
      if (sql === "COMMIT" && finalWrite)
        await delay(3000, undefined, { ref: false });
      return result;
    });
    const model = m4Model();
    const generate = vi.fn(model.generate);
    try {
      expect(
        await generateOneArtifactJob(
          pool,
          { ...model, generate },
          { ...active, id },
          { deadlineMs: 1500 },
        ),
      ).toEqual({ status: "publication_uncertain" });
    } finally {
      restore();
    }
    expect(generate).not.toHaveBeenCalled();
    expect(await m4Artifacts(active)).toHaveLength(6);
    expect(
      await new PostgresGenerationJobs(second, active).readExecution(id),
    ).toMatchObject([
      { status: "succeeded", trace: { publication: "committed" } },
    ]);
    expect(
      await generateOneArtifactJob(
        second,
        { ...model, generate },
        { ...active, id },
      ),
    ).toEqual({ status: "idle" });
    expect(generate).not.toHaveBeenCalled();
  }, 8000);

  it("replays the original canonical batch after an unconfirmed rolled-back transaction", async () => {
    const { active, id, candidate } = await m4Source();
    let inserting = false;
    let lost = false;
    const restore = interceptGenerationSql(pool, async (sql, submit) => {
      if (sql.includes("INSERT INTO handovr_m1.artifacts")) inserting = true;
      if (sql === "COMMIT" && inserting && !lost) {
        lost = true;
        throw new Error("Synthetic pre-submission COMMIT failure");
      }
      return submit();
    });
    const model = m4Model();
    const generate = vi.fn(model.generate);
    try {
      expect(
        await generateOneArtifactJob(pool, { ...model, generate }, candidate),
      ).toEqual({ status: "succeeded" });
    } finally {
      restore();
    }
    expect(lost).toBe(true);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(await m4Artifacts(active)).toHaveLength(6);
    expect(
      await new PostgresGenerationJobs(second, active).readExecution(id),
    ).toMatchObject([
      {
        status: "succeeded",
        trace: { reconciliation: "replayed", publication: "committed" },
      },
    ]);
  });

  it("does not repeat an expired entered attempt and rejects a partial batch", async () => {
    const { active, id, candidate } = await m4Source();
    const worker = new PostgresGenerationJobs(pool, active);
    const authority = lease(id);
    value(await worker.claim(authority));
    const source = value(await worker.loadInput(id, authority.leaseToken));
    const context = buildArtifactContext(source);
    if (!context.ok) throw new Error(context.code);
    const batch = prepareArtifactBatch(source, m4Proposal(context.value), at());
    if (!batch.ok) throw new Error(batch.code);
    expect(
      await worker.complete(
        completion(id, authority.leaseToken),
        batch.value.slice(0, 5) as unknown as PreparedArtifactBatch,
      ),
    ).toEqual({
      ok: false,
      code: "invalid_state",
    });
    value(await worker.beginInvocation(id, authority.leaseToken, {}));
    await second.query(
      "UPDATE handovr_m1.generation_jobs SET lease_until=clock_timestamp() WHERE id=$1",
      [id],
    );
    const model = m4Model();
    const generate = vi.fn(model.generate);
    expect(
      await generateOneArtifactJob(second, { ...model, generate }, candidate),
    ).toEqual({ status: "idle" });
    expect(generate).not.toHaveBeenCalled();
    expect(await worker.readExecution(id)).toMatchObject([
      {
        status: "failed",
        trace: { outcome: "invocation_unconfirmed" },
      },
    ]);
    expect(await m4Artifacts(active)).toEqual([]);
  });

  it("creates only one authorized regeneration, keeps old versions, and preserves them after failure", async () => {
    const { active, claim, candidate } = await m4Source();
    expect(await generateOneArtifactJob(pool, m4Model(), candidate)).toEqual({
      status: "succeeded",
    });
    const approved = (await m4Review(active, claim, "approve")).claim;
    const repo = new PostgresGenerationJobs(pool, active);
    const requirement = (await repo.listRegenerationRequirements())[0]!;
    const authorization = {
      actor: actor(active.projectId),
      discoveryRevision: requirement.discovery_revision,
      reviewRevision: requirement.review_revision,
      sourceSequence: requirement.source_sequence,
      previousJobId: requirement.previous_job_id,
    };
    expect(
      await repo.authorizeRegeneration({
        ...authorization,
        actor: { ...authorization.actor, role: "invited_sme" },
      }),
    ).toEqual({
      ok: false,
      code: "scope_mismatch",
    });
    expect(
      await repo.authorizeRegeneration({
        ...authorization,
        sourceSequence: authorization.sourceSequence + 1,
      }),
    ).toEqual({
      ok: false,
      code: "revision_conflict",
    });
    await vi.waitFor(
      async () => {
        const { rows } = await second.query<{ ready: boolean }>(
          "SELECT available_at <= clock_timestamp() AS ready FROM handovr_m1.generation_sources WHERE project_id=$1 AND interview_id=$2",
          bind(active),
        );
        expect(rows[0]?.ready).toBe(true);
      },
      { timeout: 7000, interval: 50 },
    );
    const ids = await Promise.all(
      [repo, new PostgresGenerationJobs(second, active)].map(
        async (worker) =>
          value(await worker.authorizeRegeneration(authorization)).jobId,
      ),
    );
    expect(new Set(ids).size).toBe(1);
    const [id] = ids;
    expect(
      await generateOneArtifactJob(pool, m4Model(), { ...active, id: id! }),
    ).toEqual({ status: "succeeded" });
    const history = value(
      await new PostgresArtifacts(second).history(active, "knowledge_document"),
    );
    expect(history).toMatchObject([
      {
        version: 2,
        reviewStatus: "draft",
        claimEvidence: [
          { claimId: claim.id, claimRevision: 1, reviewStatus: "approved" },
        ],
      },
      {
        version: 1,
        reviewStatus: "stale",
        claimEvidence: [
          { claimId: claim.id, claimRevision: 0, reviewStatus: "draft" },
        ],
      },
    ]);
    await m4Review(active, approved, "approve");
    expect(await repo.authorizeRegeneration(authorization)).toEqual({
      ok: false,
      code: "revision_conflict",
    });
    const latest = (await repo.listRegenerationRequirements())[0]!;
    const next = value(
      await repo.authorizeRegeneration({
        ...authorization,
        reviewRevision: latest.review_revision,
        previousJobId: latest.previous_job_id,
      }),
    );
    const failed = m4Model(async () => ({
      ok: false,
      code: "invalid_output",
      responseConfirmed: true,
    }));
    expect(
      await generateOneArtifactJob(pool, failed, { ...active, id: next.jobId }),
    ).toEqual({ status: "failed" });
    expect(await m4Artifacts(active)).toHaveLength(12);
    const unrelated = await session();
    await voice.end(unrelated.callSid, "completed", "completed", unrelated);
    expect(
      await deleteProject(pool, {
        projectId: active.projectId,
        expectedRevision: 0,
        actor: actor(active.projectId),
      }),
    ).toEqual({
      ok: true,
      value: undefined,
    });
    for (const table of [
      "artifacts",
      "artifact_claims",
      "generation_jobs",
      "generation_job_attempts",
      "generation_requirements",
    ])
      expect(
        (
          await second.query(
            "SELECT 1 FROM handovr_m1." + table + " WHERE project_id=$1",
            [active.projectId],
          )
        ).rowCount,
      ).toBe(0);
    expect(
      (
        await second.query("SELECT 1 FROM handovr_m1.projects WHERE id=$1", [
          unrelated.projectId,
        ])
      ).rowCount,
    ).toBe(1);
  }, 14000);

  it("keeps the reduced writer out of the production repository runtime", async () => {
    const { active, id, claim } = await m4Source();
    const repo = new PostgresGenerationJobs(pool, active);
    const authority = lease(id);
    value(await repo.claim(authority));
    const raw = completion(id, authority.leaseToken);
    const fixture = fixtureArtifact(active, claim);
    const erasedPrivateMethod: unknown = Reflect.get(repo, "publish");
    if (typeof erasedPrivateMethod === "function")
      await Reflect.apply(erasedPrivateMethod, repo, [
        raw,
        {
          kind: "artifact",
          digest: "0".repeat(64),
          records: () => [fixture],
        },
      ]);
    expect(await m4Artifacts(active)).toEqual([]);
    expect(
      await repo.reconcileCompletion(raw, {} as PreparedArtifactBatch),
    ).toEqual({
      ok: false,
      code: "invalid_state",
    });
    expect(Reflect.has(repo, "run")).toBe(false);
    expect(Reflect.has(repo, "claimHistoricalFixture")).toBe(false);
    expect(Reflect.has(repo, "completeHistoricalFixture")).toBe(false);
    expect(typeof erasedPrivateMethod).toBe("undefined");
  });

  it("does not enter the adapter when database lease time cannot preserve the completion reserve", async () => {
    const { active, id, candidate } = await m4Source();
    const model = m4Model();
    const generate = vi.fn(model.generate);
    const currentTime = Date.now.bind(Date);
    // The application clock requests an absolute expiry that is only ten
    // seconds in the database's future, although the worker sees 120 seconds.
    const skew = vi
      .spyOn(Date, "now")
      .mockImplementation(() => currentTime() - 110_000);
    try {
      await generateOneArtifactJob(pool, { ...model, generate }, candidate);
    } finally {
      skew.mockRestore();
    }
    expect(generate).not.toHaveBeenCalled();
    expect(await m4Artifacts(active)).toEqual([]);
    expect(
      await new PostgresGenerationJobs(second, active).readExecution(id),
    ).toMatchObject([{ invocation_entered_at: null }]);
  });

  it("resamples database lease authority before durably entering synthesis", async () => {
    const { active, id, candidate } = await m4Source();
    const model = m4Model();
    const generate = vi.fn(model.generate);
    let loaded = false;
    let shortened = false;
    const restore = interceptGenerationSql(pool, async (sql, submit) => {
      const result = await submit();
      if (sql.includes("AND status = 'leased' AND lease_token = $4"))
        loaded = true;
      if (sql === "COMMIT" && loaded && !shortened) {
        await second.query(
          "UPDATE handovr_m1.generation_jobs SET lease_until=clock_timestamp()+interval '5 seconds' WHERE id=$1",
          [id],
        );
        shortened = true;
      }
      return result;
    });
    try {
      expect(
        await generateOneArtifactJob(pool, { ...model, generate }, candidate),
      ).toEqual({
        status: "failed",
      });
    } finally {
      restore();
    }
    expect(shortened).toBe(true);
    expect(generate).not.toHaveBeenCalled();
    expect(await m4Artifacts(active)).toEqual([]);
    expect(
      await new PostgresGenerationJobs(second, active).readExecution(id),
    ).toMatchObject([
      { invocation_entered_at: null, trace: { actualInvocations: 0 } },
    ]);
  });

  it("charges time spent in request hooks to the dispatch worker budget", async () => {
    const app = Fastify();
    app.addHook("onRequest", async () => {
      await delay(80);
    });
    const model = m4Model();
    const generate = vi.fn(model.generate);
    const routePool = openVoicePool(databaseUrl);
    addGenerationDispatch(
      app,
      routePool,
      config.CRON_SECRET,
      { ...model, generate },
      { deadlineMs: 30 },
    );
    let checkouts = 0;
    routePool.on("acquire", () => {
      checkouts += 1;
    });
    try {
      const response = await app.inject({
        method: "POST",
        url: generationDispatchPath,
        headers: { authorization: "Bearer " + config.CRON_SECRET },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ status: "budget_exhausted" });
      expect(checkouts).toBe(0);
      expect(generate).not.toHaveBeenCalled();
    } finally {
      await app.close();
      await routePool.end();
    }
  });

  it("rejects body framing before waiting for a dispatch payload", async () => {
    const model = m4Model();
    const generate = vi.fn(model.generate);
    const app = await buildApp(
      {
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        voice: {
          ...config,
          DATABASE_URL: databaseUrl,
          VOICE_DISCOVERY_MODE: "durable",
          ARTIFACT_GENERATION_ENABLED: "true",
        },
      },
      undefined,
      undefined,
      undefined,
      { ...model, generate },
    );
    try {
      await app.listen({ host: "127.0.0.1", port: 0 });
      const address = app.server.address() as AddressInfo;
      const response = await new Promise<number | undefined>(
        (resolve, reject) => {
          const req = httpRequest(
            {
              host: "127.0.0.1",
              port: address.port,
              path: generationDispatchPath,
              method: "POST",
              headers: {
                authorization: "Bearer " + config.CRON_SECRET,
                "content-type": "application/json",
                "content-length": "1",
              },
              signal: AbortSignal.timeout(1_000),
            },
            (response) => {
              response.resume();
              resolve(response.statusCode);
            },
          );
          req.on("error", reject);
          req.flushHeaders();
        },
      );
      expect(response).toBe(400);
      expect(generate).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("protects M4 dispatch and returns only bounded job status", async () => {
    const { active } = await m4Source();
    const generate = vi.fn(m4Model().generate);
    const app = await buildApp(
      {
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        voice: {
          ...config,
          DATABASE_URL: databaseUrl,
          VOICE_DISCOVERY_MODE: "durable",
          ARTIFACT_GENERATION_ENABLED: "true",
        },
      },
      undefined,
      undefined,
      undefined,
      { modelId: "scripted", generate },
    );
    try {
      const denied = await app.inject({
        method: "POST",
        url: generationDispatchPath,
      });
      expect(denied.statusCode).toBe(401);
      expect(denied.headers["cache-control"]).toContain("no-store");
      expect(
        (await app.inject({ method: "GET", url: generationDispatchPath }))
          .statusCode,
      ).toBe(405);
      // Other repository cases also create pending jobs. Drain exactly this fixture first.
      await pool.query(
        "UPDATE handovr_m1.generation_jobs SET available_at='2000-01-01' WHERE project_id=$1",
        [active.projectId],
      );
      const done = await app.inject({
        method: "POST",
        url: generationDispatchPath,
        headers: { authorization: "Bearer " + config.CRON_SECRET },
      });
      expect(done.statusCode).toBe(200);
      expect(done.json()).toEqual({ status: "succeeded" });
      expect(done.headers["vercel-cdn-cache-control"]).toBe("no-store");
      expect(generate).toHaveBeenCalledTimes(1);
      expect(await m4Artifacts(active)).toHaveLength(6);
    } finally {
      await app.close();
    }
  });

  const completion = (jobId: string, leaseToken: string) => ({
    jobId,
    leaseToken,
    now: at(),
    idempotencyKey: "completion:" + randomUUID(),
  });

  it("migrates fresh databases concurrently and supports replay", async () => {
    await migrateDatabase(pool);
    expect(
      (
        await pool.query(
          "SELECT version FROM handovr_m1.migrations ORDER BY version",
        )
      ).rows,
    ).toEqual([1, 2, 3, 4, 5, 6].map((version) => ({ version })));
  });

  it.each([1, 2])(
    "upgrades migration %i and preserves M1 state",
    async (version) => {
      const legacy = await database();
      try {
        if (version === 1) {
          await legacy.pool.query(
            await readFile(
              new URL("../migrations/001_voice.sql", import.meta.url),
              "utf8",
            ),
          );
          await legacy.pool.query(
            "INSERT INTO handovr_m1.projects VALUES ('project:old','legacy')",
          );
          await legacy.pool.query(
            "INSERT INTO handovr_m1.participants VALUES ('project:old','participant:old')",
          );
          const call = sid();
          const relay = sid("VX");
          const stamp = at();
          await legacy.pool.query(
            "INSERT INTO handovr_m1.calls (sid, trace_id, step, closed) VALUES ($1,$2,$3,true)",
            [call, randomUUID(), randomUUID()],
          );
          await legacy.pool.query(
            "INSERT INTO handovr_m1.interviews (project_id,id,participant_id,invitation_id,selector,verifier,expires_at,call_sid,session_sid,revision,live_until,state) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,3,$10,$11)",
            [
              "project:old",
              "interview:old",
              "participant:old",
              "invitation:old",
              Buffer.alloc(32, 1),
              Buffer.alloc(32, 2),
              stamp,
              call,
              relay,
              stamp,
              {
                id: "interview:old",
                projectId: "project:old",
                participantId: "participant:old",
                status: "completed",
                consentStatus: "granted",
                startedAt: stamp,
                endedAt: stamp,
                terminationReason: "completed",
                providerCall: {
                  provider: "twilio",
                  callId: call,
                  sessionId: relay,
                },
              },
            ],
          );
          await legacy.pool.query(
            "INSERT INTO handovr_m1.turns (project_id,interview_id,session_sid,turn_id,event_id,sequence,role,body,recorded_at,delivery) VALUES ('project:old','interview:old',$1,'turn:legacy','voice:legacy',1,'user',$2,$3,NULL)",
            [relay, statement, stamp],
          );
        } else {
          await migrateVoice(legacy.pool);
          const old = new VoiceStore(
            legacy.pool,
            config.INVITATION_VERIFIER_SECRET,
            5,
          );
          const active = await session(old);
          await old.persistTurn(
            active,
            "voice:legacy",
            "user",
            statement,
            at(),
          );
          await old.persistTurn(
            active,
            "assistant:legacy",
            "assistant",
            "Who approves exceptions?",
            at(),
          );
          await old.output(active, "assistant:legacy", () => true);
          await old.interrupt(active, "assistant:legacy");
          await old.end(active.callSid, "completed", "completed", active);
          await old.withdrawConsent(active, 4);
        }
        await legacy.pool.query(
          "INSERT INTO handovr_m1.jobs (id) VALUES ($1)",
          [randomUUID()],
        );
        const snapshot = async () => ({
          turns: (
            await legacy.pool.query(
              "SELECT * FROM handovr_m1.turns ORDER BY sequence",
            )
          ).rows,
          interviews: (
            await legacy.pool.query(
              "SELECT state, revision, live_until, invitation_id, call_sid, session_sid FROM handovr_m1.interviews",
            )
          ).rows,
          withdrawal:
            version === 2
              ? (
                  await legacy.pool.query(
                    "SELECT withdrawn_at, withdrawal_event_id FROM handovr_m1.interviews",
                  )
                ).rows
              : [],
          jobs: (await legacy.pool.query("SELECT * FROM handovr_m1.jobs")).rows,
        });
        const before = await snapshot();
        await migrateDatabase(legacy.pool);
        expect(await snapshot()).toEqual(before);
        expect(
          (await legacy.pool.query("SELECT * FROM handovr_m1.discovery_states"))
            .rowCount,
        ).toBe(0);
        await expect(
          invite(
            new VoiceStore(legacy.pool, config.INVITATION_VERIFIER_SECRET, 5),
          ),
        ).resolves.toHaveProperty("step");
      } finally {
        await legacy.close();
      }
    },
    15000,
  );

  async function reviewedSchema(target: Pool) {
    await migrateVoice(target);
    for (const [i, name] of [
      "003_discovery.sql",
      "004_generation_handoff.sql",
    ].entries()) {
      const sql = await readFile(
        new URL("../migrations/" + name, import.meta.url),
        "utf8",
      );
      await target.query(sql);
      await target.query("INSERT INTO handovr_m1.migrations VALUES ($1)", [
        i + 3,
      ]);
    }
  }

  it("upgrades reviewed M3 data, repairs a stranded job and leaves legacy decisions and events explicitly partial", async () => {
    const legacy = await database();
    try {
      await reviewedSchema(legacy.pool);
      const old = new VoiceStore(
        legacy.pool,
        config.INVITATION_VERIFIER_SECRET,
        5,
        true,
      );
      const active = await session(old);
      const eventId = "voice:" + active.sessionSid + "_2";
      await old.persistTurn(active, eventId, "user", statement, at());
      const {
        rows: [turn],
      } = await legacy.pool.query<{ turn_id: string; sequence: number }>(
        "SELECT turn_id,sequence FROM handovr_m1.turns WHERE project_id=$1 AND interview_id=$2",
        bind(active),
      );
      if (!turn) throw new Error("Missing legacy evidence");
      const claimId = "claim:" + randomUUID();
      const stamp = at();
      const claim = {
        id: claimId,
        projectId: active.projectId,
        interviewId: active.interviewId,
        type: "fact",
        statement,
        confidence: 0.8,
        revision: 1,
        reviewStatus: "rejected",
        sourceTurnIds: [turn.turn_id],
        createdAt: stamp,
        updatedAt: stamp,
      };
      await legacy.pool.query(
        "INSERT INTO handovr_m1.claims (project_id,interview_id,id,revision,payload) VALUES ($1,$2,$3,1,$4)",
        [...bind(active), claimId, claim],
      );
      await legacy.pool.query(
        "INSERT INTO handovr_m1.claim_evidence (project_id,interview_id,claim_id,turn_id) VALUES ($1,$2,$3,$4)",
        [...bind(active), claimId, turn.turn_id],
      );
      const reviewer = "user:synthetic-operator";
      const audit = {
        id: "review:" + randomUUID(),
        projectId: active.projectId,
        interviewId: active.interviewId,
        claimId,
        reviewerId: reviewer,
        action: "reject",
        expectedRevision: 0,
        resultingRevision: 1,
        timestamp: stamp,
      };
      await legacy.pool.query(
        "INSERT INTO handovr_m1.claim_reviews VALUES ($1,$2,$3,1,$4,$5,$6)",
        [
          ...bind(active),
          claimId,
          reviewer,
          audit,
          { ...claim, revision: 0, reviewStatus: "draft" },
        ],
      );
      await legacy.pool.query(
        "UPDATE handovr_m1.interviews SET state=state || $3::jsonb, revision=revision+1, review_revision=1 WHERE project_id=$1 AND id=$2",
        [
          ...bind(active),
          {
            status: "interrupted",
            terminationReason: "interruption",
            endedAt: stamp,
            updatedAt: stamp,
          },
        ],
      );
      await legacy.pool.query(
        "UPDATE handovr_m1.calls SET closed=true, closed_at=clock_timestamp()+interval '1ms' WHERE sid=$1",
        [active.callSid],
      );
      await legacy.pool.query(
        "INSERT INTO handovr_m1.discovery_completion (project_id,interview_id,source_revision) VALUES ($1,$2,0)",
        bind(active),
      );
      const oldId = "job:" + randomUUID();
      await legacy.pool.query(
        "INSERT INTO handovr_m1.generation_jobs (id,project_id,interview_id,idempotency_key,source_revision,source_review_revision,source_sequence,status,attempt,available_at,completed_at,failure) VALUES ($3,$1,$2,'generation:initial',0,0,$4,'cancelled',1,clock_timestamp(),clock_timestamp(),'source_changed')",
        [...bind(active), oldId, turn.sequence],
      );
      const token = randomUUID();
      await legacy.pool.query(
        "INSERT INTO handovr_m1.generation_job_attempts (project_id,interview_id,job_id,attempt,lease_token) VALUES ($1,$2,$3,1,$4)",
        [...bind(active), oldId, token],
      );
      await legacy.pool.query(
        "INSERT INTO handovr_m1.discovery_operations (project_id,interview_id,operation_key,turn_id,session_sid,interview_revision,token,lease_until,finished_at,control_outcome) VALUES ($1,$2,$3,$4,$5,$6,$7,clock_timestamp(),clock_timestamp(),'close')",
        [
          ...bind(active),
          eventId,
          turn.turn_id,
          active.sessionSid,
          active.revision,
          randomUUID(),
        ],
      );
      await legacy.pool.query(
        "INSERT INTO handovr_m1.discovery_events (event_id,project_id,interview_id,turn_id,trace_id,stage) VALUES ($3,$1,$2,$4,$5,'turn_finished')",
        [...bind(active), randomUUID(), turn.turn_id, randomUUID()],
      );
      await migrateDatabase(legacy.pool);
      await migrateDatabase(legacy.pool);
      expect(
        (
          await legacy.pool.query(
            "SELECT status,source_review_revision,source_sequence,replaces_job_id FROM handovr_m1.generation_jobs ORDER BY source_review_revision",
          )
        ).rows,
      ).toEqual([
        {
          status: "cancelled",
          source_review_revision: 0,
          source_sequence: turn.sequence,
          replaces_job_id: null,
        },
        {
          status: "pending",
          source_review_revision: 1,
          source_sequence: turn.sequence,
          replaces_job_id: oldId,
        },
      ]);
      expect(
        (
          await legacy.pool.query(
            "SELECT lease_token FROM handovr_m1.generation_job_attempts",
          )
        ).rows,
      ).toEqual([{ lease_token: token }]);
      expect(
        (await legacy.pool.query("SELECT audit FROM handovr_m1.claim_reviews"))
          .rows,
      ).toEqual([{ audit }]);
      expect(
        await new PostgresDiscoveryRepository(legacy.pool).reconcile({
          projectId: active.projectId,
          interviewId: active.interviewId,
          sessionId: active.sessionSid,
          idempotencyKey: eventId,
          turnId: turn.turn_id,
          expectedInterviewRevision: active.revision,
        }),
      ).toEqual({ kind: "finished", legacyOutcome: "close" });
      expect(await readDiscoveryTrace(legacy.pool, active)).toMatchObject([
        { metadata: null, operation_key: null },
      ]);
    } finally {
      await legacy.close();
    }
  }, 15000);

  it("rolls back migration 005 independently and then applies it concurrently", async () => {
    const legacy = await database();
    try {
      await reviewedSchema(legacy.pool);
      await legacy.pool.query(
        "CREATE TABLE handovr_m1.generation_requirements (sentinel integer)",
      );
      await expect(migrateDatabase(legacy.pool)).rejects.toMatchObject({
        code: "42P07",
      });
      expect(
        (
          await legacy.pool.query(
            "SELECT max(version) AS version FROM handovr_m1.migrations",
          )
        ).rows,
      ).toEqual([{ version: 4 }]);
      expect(
        (
          await legacy.pool.query(
            "SELECT column_name FROM information_schema.columns WHERE table_schema='handovr_m1' AND table_name='generation_jobs' AND column_name='replaces_job_id'",
          )
        ).rowCount,
      ).toBe(0);
      await legacy.pool.query("DROP TABLE handovr_m1.generation_requirements");
      await Promise.all([
        migrateDatabase(legacy.pool),
        migrateDatabase(legacy.pool),
      ]);
      expect(
        (
          await legacy.pool.query(
            "SELECT max(version) AS version FROM handovr_m1.migrations",
          )
        ).rows,
      ).toEqual([{ version: 6 }]);
    } finally {
      await legacy.close();
    }
  }, 15000);

  it("upgrades migration 005 transactionally and preserves old artifact, job and regeneration rows", async () => {
    const legacy = await database();
    try {
      await reviewedSchema(legacy.pool);
      await legacy.pool.query(
        await readFile(
          new URL(
            "../migrations/005_discovery_recovery_and_generation_consistency.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      await legacy.pool.query("INSERT INTO handovr_m1.migrations VALUES (5)");
      const old = new VoiceStore(
        legacy.pool,
        config.INVITATION_VERIFIER_SECRET,
        5,
        true,
      );
      const active = await session(old);
      await old.persistTurn(
        active,
        "voice:" + active.sessionSid + "_2",
        "user",
        statement,
        at(),
      );
      await old.end(active.callSid, "completed", "completed", active);
      const scope = bind(active);
      const {
        rows: [job],
      } = await legacy.pool.query<{ id: string; source_sequence: number }>(
        "SELECT id, source_sequence FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2",
        scope,
      );
      if (!job) throw new Error("Missing legacy job");
      const key = randomUUID();
      await legacy.pool.query(
        `UPDATE handovr_m1.generation_jobs SET status='succeeded', attempt=1,
        completed_at=clock_timestamp(), lease_token=$2,completion_key=$2,completion_hash=repeat('0',64) WHERE id=$1`,
        [job.id, key],
      );
      await legacy.pool.query(
        `INSERT INTO handovr_m1.generation_job_attempts
        (project_id,interview_id,job_id,attempt,lease_token) VALUES ($1,$2,$3,1,$4)`,
        [...scope, job.id, key],
      );
      const artifact = artifactSchema.parse({
        id: "artifact:legacy",
        projectId: active.projectId,
        interviewId: active.interviewId,
        version: 1,
        type: "business_rules",
        rules: [],
        claimDependencies: [],
        reviewStatus: "draft",
        generation: { generatedAt: at() },
        staleness: { stale: false },
        createdAt: at(),
        updatedAt: at(),
      });
      await legacy.pool.query(
        `INSERT INTO handovr_m1.artifacts
        (project_id,interview_id,id,job_id,kind,version,status,payload)
        VALUES ($1,$2,$3,$4,$5,1,'draft',$6)`,
        [...scope, artifact.id, job.id, artifact.type, artifact],
      );
      await legacy.pool.query(
        `INSERT INTO handovr_m1.generation_requirements
        (project_id,interview_id,discovery_revision,review_revision,source_sequence,previous_job_id)
        VALUES ($1,$2,0,1,$3,$4)`,
        [...scope, job.source_sequence, job.id],
      );
      await legacy.pool.query(
        "ALTER TABLE handovr_m1.generation_job_attempts ADD COLUMN trace text",
      );
      await expect(migrateDatabase(legacy.pool)).rejects.toMatchObject({
        code: "42701",
      });
      expect(
        (
          await legacy.pool.query(
            "SELECT max(version) AS version FROM handovr_m1.migrations",
          )
        ).rows,
      ).toEqual([{ version: 5 }]);
      expect(
        (
          await legacy.pool.query(
            "SELECT 1 FROM information_schema.columns WHERE table_schema='handovr_m1' AND table_name='generation_job_attempts' AND column_name='artifact_worker'",
          )
        ).rowCount,
      ).toBe(0);
      await legacy.pool.query(
        "ALTER TABLE handovr_m1.generation_job_attempts DROP COLUMN trace",
      );
      await Promise.all([
        migrateDatabase(legacy.pool),
        migrateDatabase(legacy.pool),
      ]);
      await migrateDatabase(legacy.pool);
      expect(
        (
          await legacy.pool.query(
            "SELECT max(version) AS version FROM handovr_m1.migrations",
          )
        ).rows,
      ).toEqual([{ version: 6 }]);
      expect(
        value(
          await new PostgresArtifacts(legacy.pool).find(active, artifact.id),
        ),
      ).toEqual(artifact);
      const repo = new PostgresGenerationJobs(legacy.pool, active);
      expect(await repo.readExecution(job.id)).toMatchObject([
        {
          status: "succeeded",
          attempt: 1,
          invocation_entered_at: null,
          trace: {},
        },
      ]);
      expect(await repo.listRegenerationRequirements()).toMatchObject([
        {
          status: "awaiting_authorization",
          previous_job_id: job.id,
          authorized_job_id: null,
        },
      ]);
    } finally {
      await legacy.close();
    }
  }, 15000);

  it("rolls back early schema changes after a real DDL failure", async () => {
    const legacy = await database();
    try {
      await migrateVoice(legacy.pool);
      await legacy.pool.query(
        "CREATE TABLE handovr_m1.generation_jobs (sentinel integer)",
      );
      await expect(migrateDatabase(legacy.pool)).rejects.toMatchObject({
        code: "42P07",
      });
      expect(
        (
          await legacy.pool.query(
            "SELECT to_regclass('handovr_m1.discovery_states') AS state",
          )
        ).rows,
      ).toEqual([{ state: null }]);
      await legacy.pool.query("DROP TABLE handovr_m1.generation_jobs");
      await migrateDatabase(legacy.pool);
    } finally {
      await legacy.close();
    }
  });

  it("allows runtime schema reads with no migration or DDL privileges", async () => {
    const role = "m3_runtime_" + randomUUID().replaceAll("-", "");
    const connection = await pool.connect();
    try {
      await connection.query("CREATE ROLE " + role + " NOLOGIN");
      await connection.query("GRANT USAGE ON SCHEMA handovr_m1 TO " + role);
      await connection.query(
        "GRANT SELECT ON handovr_m1.migrations TO " + role,
      );
      await connection.query(
        "GRANT SELECT ON ALL TABLES IN SCHEMA handovr_m1 TO " + role,
      );
      await connection.query(
        "GRANT UPDATE ON handovr_m1.interviews, handovr_m1.calls TO " + role,
      );
      await connection.query(
        "GRANT INSERT, UPDATE ON handovr_m1.discovery_operations, handovr_m1.discovery_states, handovr_m1.claims, handovr_m1.claim_evidence, handovr_m1.gaps, handovr_m1.gap_claims, handovr_m1.discovery_assessment_evidence TO " +
          role,
      );
      await connection.query(
        "GRANT DELETE ON handovr_m1.gap_claims, handovr_m1.discovery_assessment_evidence TO " +
          role,
      );
      await connection.query("SET ROLE " + role);
      expect(
        (
          await connection.query(
            "SELECT max(version) AS version FROM handovr_m1.migrations",
          )
        ).rows,
      ).toEqual([{ version: 6 }]);
      await expect(
        connection.query("CREATE TABLE handovr_m1.forbidden (id integer)"),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        connection.query("INSERT INTO handovr_m1.migrations VALUES (99)"),
      ).rejects.toMatchObject({ code: "42501" });
      const active = await session();
      const input = await admit(active);
      const runtime = new Pool({
        connectionString: databaseUrl,
        options: "-c role=" + role,
        max: 1,
      });
      try {
        const repository = new PostgresDiscoveryRepository(runtime);
        const reserved = value(await repository.reserve(input, signal()));
        if (reserved.kind !== "acquired")
          throw new Error("Runtime role cannot reserve");
        expect(
          (
            await repository.applyTurnChanges(
              await prepare(reserved.request),
              reserved.request,
              signal(),
            )
          ).ok,
        ).toBe(true);
      } finally {
        await runtime.end();
      }
    } finally {
      await connection.query("RESET ROLE");
      await connection.query("DROP OWNED BY " + role);
      await connection.query("DROP ROLE " + role);
      connection.release();
    }
  });

  it("persists a project and participant with explicit objectives and scoped identity", async () => {
    const projects = new PostgresProjects(pool);
    const participants = new PostgresParticipants(second);
    const project = value(
      await projects.create(
        {
          name: "Approvals",
          objective: { statement: "Document approvals", successCriteria: [] },
          participantDisplayName: "Synthetic participant",
        },
        actor("project:other"),
      ),
    );
    expect(value(await projects.findById(project.id))).toEqual(project);
    expect(
      value(await participants.find(project.id, project.participants[0]!.id)),
    ).toEqual(project.participants[0]);
    expect(
      await participants.find("project:other", project.participants[0]!.id),
    ).toEqual({ ok: false, code: "not_found" });
  });

  it("commits scoped knowledge with evidence and supports canonical replay across pools", async () => {
    const active = await session();
    const input = await admit(active);
    const applied = await apply(input);
    expect(applied.claims).toHaveLength(1);
    expect(applied.gaps).toHaveLength(1);
    expect(applied.discovery).toMatchObject({ revision: 1, coverageScore: 15 });
    expect(
      await measure("operation reconciliation", () => remote.reconcile(input)),
    ).toEqual({ kind: "committed", result: applied });
    expect(
      value(await remote.loadTurn(input, signal())).previousCommit,
    ).toEqual(applied);
    expect(
      (
        await second.query(
          "SELECT turn_id FROM handovr_m1.claim_evidence WHERE project_id=$1 AND interview_id=$2",
          bind(active),
        )
      ).rows,
    ).toEqual([{ turn_id: input.turnId }]);
    expect(
      await remote.reserve(
        { ...input, idempotencyKey: "voice:conflicting" },
        signal(),
      ),
    ).toEqual({ ok: false, code: "duplicate" });
  });

  it("fences concurrent operations, forged commands and stale lease tokens", async () => {
    const active = await session();
    const input = await admit(active);
    const outcomes = (
      await Promise.all([
        discovery.reserve(input, signal()),
        remote.reserve(input, signal()),
      ])
    ).map(value);
    expect(outcomes.map(({ kind }) => kind).sort()).toEqual([
      "acquired",
      "in_progress",
    ]);
    const first = outcomes.find((item) => item.kind === "acquired");
    if (!first) throw new Error("Missing reservation");
    const command = await prepare(first.request);
    await pool.query(
      "UPDATE handovr_m1.discovery_operations SET lease_until=clock_timestamp()-interval '1 second' WHERE project_id=$1 AND interview_id=$2",
      bind(active),
    );
    const winner = await reserve(input);
    expect(
      await remote.applyTurnChanges(command, first.request, signal()),
    ).toEqual({ ok: false, code: "lease_lost" });
    expect(
      await remote.applyTurnChanges(structuredClone(command), winner, signal()),
    ).toEqual({ ok: false, code: "invalid_state" });
    const committed = await discovery.applyTurnChanges(
      command,
      winner,
      signal(),
    );
    expect(committed.ok).toBe(true);
    expect(await remote.applyTurnChanges(command, winner, signal())).toEqual(
      committed,
    );
    expect((await readKnowledge(pool, active)).claims).toHaveLength(1);
  });

  it("persists a contradiction and evidence-backed gap resolution atomically", async () => {
    const active = await session();
    const first = await apply(await admit(active));
    const existing = first.claims[0]!;
    const gap = first.gaps[0]!;
    const correction =
      "In an emergency Procurement may activate a supplier without Finance approval.";
    const request = await reserve(await admit(active, 3, correction));
    const analysis = proposal(request.turnId);
    analysis.newClaims[0]!.statement = correction;
    analysis.newGaps = [];
    analysis.potentialContradictions = [
      {
        claimRefs: [existing.id, "proposal:finance"],
        description: "The accounts differ on emergency approval.",
      },
    ];
    analysis.resolvedGaps = [
      { gapId: gap.id, supportingClaimRefs: ["proposal:finance"] },
    ];
    const applied = await remote.applyTurnChanges(
      await prepare(request, analysis),
      request,
      signal(),
    );
    if (!applied.ok) throw new Error("Application failed: " + applied.code);
    const result = applied.value;
    expect(result.gaps).toMatchObject([
      { id: gap.id, status: "resolved", revision: 1 },
    ]);
    expect(result.contradictions[0]?.claimIds).toEqual([
      existing.id,
      result.claims[0]!.id,
    ]);
    expect(
      (
        await pool.query(
          "SELECT claim_id FROM handovr_m1.contradiction_claims WHERE project_id=$1 AND interview_id=$2",
          bind(active),
        )
      ).rowCount,
    ).toBe(2);
  });

  it("preserves undefined coverage across a durable replay when every dimension is not applicable", async () => {
    const active = await session();
    const request = await reserve(await admit(active));
    const analysis = proposal(request.turnId);
    analysis.newClaims = [];
    analysis.newGaps = [];
    analysis.coverageUpdates = businessProcessDiscoveryProfile.dimensions.map(
      ({ id }) => ({
        dimensionId: id,
        state: "not_applicable",
        reason: "Excluded by the scripted scope.",
        evidenceTurnIds: [request.turnId],
      }),
    );
    const result = await discovery.applyTurnChanges(
      await prepare(request, analysis),
      request,
      signal(),
    );
    expect(result.ok).toBe(true);
    expect(
      (await readKnowledge(second, active)).discovery?.coverageScore,
    ).toBeUndefined();
    expect(await remote.reconcile(request)).toMatchObject({
      kind: "committed",
    });
  });

  it("rejects incorrect scope, session, turn and revisions", async () => {
    const active = await session();
    const other = await session();
    const input = await admit(active);
    for (const [request, code] of [
      [{ ...input, projectId: other.projectId }, "scope_mismatch"],
      [{ ...input, interviewId: other.interviewId }, "scope_mismatch"],
      [{ ...input, sessionId: other.sessionSid }, "lease_lost"],
      [{ ...input, turnId: "turn:missing" }, "not_found"],
      [
        { ...input, expectedInterviewRevision: active.revision + 1 },
        "revision_conflict",
      ],
    ] as const)
      expect(await discovery.loadTurn(request, signal())).toEqual({
        ok: false,
        code,
      });
  });

  it("enforces scope and SME role on claim evidence foreign keys", async () => {
    const active = await session();
    const unrelated = await admit(await session());
    const input = await admit(active);
    const claim = (await apply(input)).claims[0]!;
    const insert =
      "INSERT INTO handovr_m1.claim_evidence (project_id, interview_id, claim_id, turn_id) VALUES ($1,$2,$3,$4)";
    await expect(
      pool.query(insert, [...bind(active), claim.id, unrelated.turnId]),
    ).rejects.toMatchObject({ code: "23503" });
    await voice.persistTurn(
      active,
      "assistant:fixture",
      "assistant",
      "What happens next?",
      at(),
    );
    const {
      rows: [assistant],
    } = await pool.query<{ turn_id: string }>(
      "SELECT turn_id FROM handovr_m1.turns WHERE project_id=$1 AND interview_id=$2 AND role='assistant'",
      bind(active),
    );
    await expect(
      pool.query(insert, [...bind(active), claim.id, assistant?.turn_id]),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("rejects a stale application after a newer generation advances discovery", async () => {
    const active = await session();
    const old = await reserve(await admit(active));
    const command = await prepare(old);
    await apply(await admit(active, 3));
    expect(await discovery.applyTurnChanges(command, old, signal())).toEqual({
      ok: false,
      code: "revision_conflict",
    });
    expect((await readKnowledge(pool, active)).discovery?.revision).toBe(1);
  });

  it.each(["withdraw", "close", "deadline"] as const)(
    "rechecks %s inside the application fence",
    async (event) => {
      const active = await session();
      const request = await reserve(await admit(active));
      const command = await prepare(request);
      const other = new VoiceStore(
        second,
        config.INVITATION_VERIFIER_SECRET,
        5,
        true,
      );
      if (event === "withdraw") await other.withdrawConsent(active, 4);
      if (event === "close")
        await other.end(active.callSid, "interrupted", "interruption");
      if (event === "deadline")
        await second.query(
          "UPDATE handovr_m1.interviews SET live_until=clock_timestamp()-interval '1ms' WHERE project_id=$1 AND id=$2",
          bind(active),
        );
      expect(
        await discovery.applyTurnChanges(command, request, signal()),
      ).toEqual({
        ok: false,
        code:
          event === "withdraw"
            ? "consent_withdrawn"
            : event === "close"
              ? "invalid_state"
              : "lease_lost",
      });
      expect(await readKnowledge(second, active)).toEqual(emptyKnowledge);
    },
  );

  it.each([
    "INSERT INTO handovr_m1.claims",
    "INSERT INTO handovr_m1.gaps",
    "UPDATE handovr_m1.discovery_operations SET finished_at",
  ])(
    "rolls back all changes on failure after real execution of %s",
    async (injected) => {
      const active = await session();
      const request = await reserve(await admit(active));
      const command = await prepare(request);
      const restore = setupFault(second, (sql) => {
        if (sql.includes(injected))
          throw new Error("Injected statement acknowledgement failure");
      });
      try {
        expect(
          await remote.applyTurnChanges(command, request, signal()),
        ).toEqual({ ok: false, code: "persistence_failure" });
        expect(await readKnowledge(pool, active)).toEqual(emptyKnowledge);
        expect(await discovery.reconcile(request)).toEqual({
          kind: "reserved",
        });
        expect(
          (await discovery.applyTurnChanges(command, request, signal())).ok,
        ).toBe(true);
      } finally {
        restore();
      }
    },
  );

  it("reconciles lost acknowledgement of a real committed transaction", async () => {
    const active = await session();
    const request = await reserve(await admit(active));
    const command = await prepare(request);
    const restore = setupFault(second, (sql, result) => {
      if (sql === "COMMIT" && result.command === "COMMIT")
        throw new Error("Injected loss of COMMIT acknowledgement");
    });
    try {
      expect(await remote.applyTurnChanges(command, request, signal())).toEqual(
        { ok: false, code: "commit_unconfirmed" },
      );
      const [first, concurrent] = await Promise.all([
        discovery.reconcile(request),
        discovery.reconcile(request),
      ]);
      expect(first).toMatchObject({
        kind: "committed",
        result: { discovery: { revision: 1 } },
      });
      expect(concurrent).toEqual(first);
      expect((await readKnowledge(pool, active)).claims).toHaveLength(1);
    } finally {
      restore();
    }
  });

  it("retains unresolved accounting and never claims a second invocation after expiry", async () => {
    const active = await session();
    const request = await reserve(await admit(active));
    expect(
      await discovery.beginInvocation(
        request,
        signal(),
        "scripted",
        "test-prompt",
      ),
    ).toBe(true);
    await second.query(
      "UPDATE handovr_m1.discovery_operations SET lease_until=clock_timestamp()-interval '1 second' WHERE project_id=$1 AND interview_id=$2",
      bind(active),
    );
    expect(await remote.reconcile(request)).toEqual({ kind: "unresolved" });
    expect(value(await discovery.reserve(request, signal()))).toEqual({
      kind: "unresolved",
    });
  });

  it("cancels an authority lock wait and cancels before COMMIT without applying knowledge", async () => {
    const active = await session();
    const request = await reserve(await admit(active));
    const command = await prepare(request);
    const held = await pool.connect();
    await held.query("BEGIN");
    await held.query(
      "SELECT sid FROM handovr_m1.calls WHERE sid=$1 FOR UPDATE",
      [active.callSid],
    );
    try {
      expect(
        await remote.applyTurnChanges(
          command,
          request,
          AbortSignal.timeout(70),
        ),
      ).toEqual({ ok: false, code: "lease_lost" });
    } finally {
      await held.query("ROLLBACK");
      held.release();
    }
    const controller = new AbortController();
    const restore = setupFault(second, (sql) => {
      if (
        sql.includes("UPDATE handovr_m1.discovery_operations SET finished_at")
      )
        controller.abort();
    });
    try {
      expect(
        await remote.applyTurnChanges(command, request, controller.signal),
      ).toEqual({ ok: false, code: "lease_lost" });
      expect(await discovery.reconcile(request)).toEqual({ kind: "reserved" });
      expect(await readKnowledge(pool, active)).toEqual(emptyKnowledge);
    } finally {
      restore();
    }
  });

  it("bounds pool checkout and preserves a confirmed commit if the caller then cancels", async () => {
    const active = await session();
    const request = await reserve(await admit(active));
    const command = await prepare(request);
    const bounded = new Pool({ connectionString: databaseUrl, max: 1 });
    const held = await bounded.connect();
    const repository = new PostgresDiscoveryRepository(bounded);
    try {
      expect(
        await repository.applyTurnChanges(
          command,
          request,
          AbortSignal.timeout(60),
        ),
      ).toEqual({ ok: false, code: "lease_lost" });
    } finally {
      held.release();
      await bounded.end();
    }
    const controller = new AbortController();
    const confirmed = await discovery.applyTurnChanges(
      command,
      request,
      controller.signal,
    );
    controller.abort();
    expect(confirmed.ok).toBe(true);
    expect(await remote.reconcile(request)).toMatchObject({
      kind: "committed",
    });
  });

  it("loads attempts after restart and binds interrupted delivery to only one adjacent answer", async () => {
    const active = await session();
    const first = await admit(active);
    const eventId = "assistant:" + active.sessionSid + "_2";
    const question: DiscoveryQuestion = {
      key: "dimension:rules",
      intent: "explore_dimension",
      speech: "What rule governs approval?",
      attempt: 1,
      sourceTurnId: first.turnId,
    };
    await measure("question persistence", () =>
      voice.persistTurn(
        active,
        eventId,
        "assistant",
        question.speech,
        at(),
        undefined,
        question,
      ),
    );
    expect(await voice.output(active, eventId, () => true)).toBe(true);
    await voice.interrupt(active, eventId);
    const answer = await admit(active, 3, "Yes.", eventId);
    const control = await readQuestionControl(second, answer);
    expect(control.precedingQuestion).toMatchObject({
      assistantEventId: eventId,
      delivery: "pending",
      interrupted: true,
    });
    expect(control.questionAttempts).toEqual([question]);
    const later = await admit(active, 4, "Yes.", eventId);
    expect(
      (await readQuestionControl(second, later)).precedingQuestion,
    ).toBeUndefined();
  });

  it("enforces the persisted attempt limit with high coverage and unresolved critical knowledge", async () => {
    const active = await session();
    let current = await admit(active);
    const ticket = await reserve(current);
    const analysis = proposal(ticket.turnId);
    analysis.newClaims[0]!.type = "fact";
    analysis.coverageUpdates = businessProcessDiscoveryProfile.dimensions.map(
      ({ id }) => ({
        dimensionId: id,
        state: "addressed",
        evidenceTurnIds: [current.turnId],
      }),
    );
    const applied = await discovery.applyTurnChanges(
      await prepare(ticket, analysis),
      ticket,
      signal(),
    );
    if (!applied.ok) throw new Error("Fixture turn failed: " + applied.code);
    const gap = applied.value.gaps[0]!;
    for (const [index, speech] of [
      "Who approves an emergency supplier?",
      "Which role handles emergency approval?",
      "Who owns emergency supplier approval?",
    ].entries()) {
      const eventId = "assistant:" + active.sessionSid + "_" + (index + 2);
      await voice.persistTurn(
        active,
        eventId,
        "assistant",
        speech,
        at(),
        undefined,
        {
          key: gap.id,
          intent: "resolve_gap",
          speech,
          attempt: index + 1,
          sourceTurnId: current.turnId,
        },
      );
      await voice.output(active, eventId, () => true);
      current = await admit(
        active,
        index + 3,
        "The standard path involves Finance.",
        eventId,
      );
    }
    const execute = createDurableVoiceDiscovery(second, config, {
      modelId: "scripted-attempts",
      analyzeTurn: async () => ({
        ok: true,
        value: {
          ...proposal(current.turnId),
          newClaims: [],
          newGaps: [],
          coverageUpdates: [],
        },
      }),
    });
    const outcome = await execute(
      { session: active, eventId: current.idempotencyKey },
      {
        signal: signal(),
        questions: [],
        requestsRemaining: 2,
        consecutiveFailures: 0,
      },
    );
    expect(outcome).toMatchObject({
      kind: "close",
      reason: "questions_exhausted",
      completion: {
        disposition: "incomplete",
        coverageScore: 100,
        unresolvedCriticalGapIds: [gap.id],
        exhaustedObjectiveKeys: [gap.id],
      },
    });
    if (outcome.kind !== "close")
      throw new Error("Expected authoritative closure");
    await voice.end(
      active.callSid,
      "completed",
      "completed",
      active,
      undefined,
      undefined,
      {
        reason: outcome.reason,
        completion: outcome.completion,
        sourceRevision: outcome.committed?.discovery.revision,
      },
    );
    const id = await readyJob(active);
    const worker = new PostgresGenerationJobs(pool, active);
    const authority = lease(id);
    value(await worker.claim(authority));
    expect(
      value(await worker.loadInput(id, authority.leaseToken)).completion,
    ).toMatchObject({ disposition: "incomplete", coverageScore: 100 });
  });

  it("creates a handoff for eligible late-drained evidence without starting post-closure discovery", async () => {
    const active = await session();
    const event = normalizeRelayEvent(active, 4, at(), {
      type: "prompt",
      voicePrompt: statement,
      last: true,
      lang: "en-US",
    });
    if (event?.type !== "final_transcript") throw new Error("Missing receipt");
    const receipt = acceptEvidence(active, event);
    if (!receipt) throw new Error("Missing accepted evidence");
    await vi.waitFor(
      () => expect(Date.now()).toBeGreaterThan(receipt.receivedAt),
      { interval: 1, timeout: 150 },
    );
    await voice.end(active.callSid, "interrupted", "interruption");
    expect(
      await voice.persistAcceptedEvidence(active, [receipt], () => true),
    ).toEqual([receipt.eventId]);
    expect(await discovery.listUnapplied(active)).toMatchObject([
      { operation_status: "absent", lifecycle: "interrupted" },
    ]);
    const id = await readyJob(active);
    const worker = new PostgresGenerationJobs(pool, active);
    const authority = lease(id);
    value(await worker.claim(authority));
    const source = value(await worker.loadInput(id, authority.leaseToken));
    expect(source).toMatchObject({
      sourceRevision: 0,
      turns: [{ text: statement }],
      terminationReason: "interruption",
    });
    expect(source.completion).toBeUndefined();
  });

  it("fences concurrent job claims and stale attempts and stops after two retries", async () => {
    const active = await session();
    await apply(await admit(active));
    await measure("closure handoff", () =>
      voice.end(active.callSid, "interrupted", "interruption", active),
    );
    await voice.end(active.callSid, "completed", "completed");
    const jobId = await readyJob(active);
    const first = new HistoricalM3GenerationFixtures(pool, active);
    const other = new HistoricalM3GenerationFixtures(second, active);
    const results = await Promise.all(
      [first, other].map((worker) =>
        measure("job claim", () => worker.claim(lease(jobId))),
      ),
    );
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    const oldToken = results.find((result) => result.ok)?.value.leaseToken;
    if (!oldToken) throw new Error("Missing first lease");
    await second.query(
      "UPDATE handovr_m1.generation_jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1",
      [jobId],
    );
    const current = lease(jobId);
    expect(value(await other.claim(current)).attemptCount).toBe(2);
    expect(await first.fail(completion(jobId, oldToken))).toEqual({
      ok: false,
      code: "lease_lost",
    });
    expect(
      value(await other.fail(completion(jobId, current.leaseToken))).status,
    ).toBe("pending");
    expect(await first.claim(lease(jobId))).toEqual({
      ok: false,
      code: "lease_lost",
    });
    await readyJob(active);
    expect(await first.claim(lease(jobId, oldToken))).toEqual({
      ok: false,
      code: "lease_lost",
    });
    const last = lease(jobId);
    expect(value(await first.claim(last)).attemptCount).toBe(3);
    expect(
      value(await first.fail(completion(jobId, last.leaseToken))).status,
    ).toBe("failed");
    expect(await other.claim(lease(jobId))).toEqual({
      ok: false,
      code: "invalid_state",
    });
    expect(
      (
        await pool.query(
          "SELECT id FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2",
          bind(active),
        )
      ).rowCount,
    ).toBe(1);
  });

  it("skips empty interviews and revokes the job after withdrawal", async () => {
    const empty = await session();
    await voice.end(empty.callSid, "completed", "completed", empty);
    expect(
      (
        await pool.query(
          "SELECT id FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2",
          bind(empty),
        )
      ).rowCount,
    ).toBe(0);
    const active = await session();
    await admit(active);
    await voice.end(active.callSid, "completed", "completed", active);
    const id = await readyJob(active);
    const worker = new HistoricalM3GenerationFixtures(pool, active);
    const authority = lease(id);
    value(await worker.claim(authority));
    await voice.withdrawConsent(active, 5);
    expect(await worker.loadInput(id, authority.leaseToken)).toEqual({
      ok: false,
      code: "lease_lost",
    });
    expect(
      (
        await pool.query(
          "SELECT status, failure FROM handovr_m1.generation_jobs WHERE id=$1",
          [id],
        )
      ).rows,
    ).toEqual([{ status: "cancelled", failure: "withdrawn" }]);
  });

  it.each([
    "caller_stop",
    "caller_intent_unclear",
    "request_budget",
    "duration_expired",
    "coverage_target",
    "questions_exhausted",
  ] as const)(
    "recovers the exact %s decision before speech and after a terminal callback",
    async (reason) => {
      const active = await session();
      const input = await reserve(await admit(active));
      const completion = {
        disposition: "incomplete" as const,
        coverageScore: 0,
        unresolvedCriticalGapIds: [],
        unresolvedContradictionIds: [],
        exhaustedObjectiveKeys: [],
      };
      const outcome = {
        kind: "close" as const,
        reason,
        completion,
        speech: "Synthetic closing acknowledgement.",
      };
      const settled = value(await discovery.settle(input, outcome));
      expect(value(await remote.settle(input, outcome))).toEqual(settled);
      expect(
        await remote.settle(input, {
          ...outcome,
          reason: reason === "caller_stop" ? "request_budget" : "caller_stop",
        }),
      ).toEqual({ ok: false, code: "duplicate" });
      expect(
        await remote.settle(
          { ...input, reservationToken: randomUUID() },
          outcome,
        ),
      ).toEqual({ ok: false, code: "lease_lost" });
      await new VoiceStore(
        second,
        config.INVITATION_VERIFIER_SECRET,
        5,
        true,
      ).end(active.callSid, "interrupted", "interruption");
      expect(await remote.reconcile(input)).toEqual({
        kind: "finished",
        progress: settled,
      });
      expect(
        (
          await pool.query(
            "SELECT assessment, discovery_reason, termination_event FROM handovr_m1.discovery_completion WHERE project_id=$1 AND interview_id=$2",
            bind(active),
          )
        ).rows,
      ).toEqual([
        {
          assessment: completion,
          discovery_reason: reason,
          termination_event: "provider_callback",
        },
      ]);
      expect(
        (
          await pool.query(
            "SELECT role FROM handovr_m1.turns WHERE project_id=$1 AND interview_id=$2",
            bind(active),
          )
        ).rows,
      ).toEqual([{ role: "user" }]);
    },
  );

  it.each([
    "clarify_intent",
    "resume_discovery",
    "recoverable",
    "terminal",
  ] as const)(
    "keeps the canonical %s decision distinct from cancellation",
    async (kind) => {
      const active = await session();
      const input = await reserve(await admit(active));
      const question: DiscoveryQuestion = {
        intent: kind === "clarify_intent" ? "clarify_stop" : "clarify",
        key: "clarify:fixture",
        speech: "Would you like to stop?",
        attempt: 1,
        sourceTurnId: input.turnId,
      };
      const outcome: DiscoveryOutcome =
        kind === "recoverable"
          ? { kind: "failure", reason: "invalid_output", question }
          : kind === "terminal"
            ? {
                kind: "failure",
                reason: "provider_unavailable",
                close: "failure_budget",
              }
            : { kind, question };
      value(await discovery.settle(input, outcome));
      const model = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>();
      const execute = createDurableVoiceDiscovery(second, config, {
        modelId: "scripted-recovery",
        analyzeTurn: model,
      });
      const recovered = await execute(
        { session: active, eventId: input.idempotencyKey },
        {
          signal: signal(),
          questions: [],
          consecutiveFailures: 0,
          requestsRemaining: 1,
        },
      );
      expect(recovered).toMatchObject({
        kind: "operation_recovery",
        state: "finished",
        progress: {
          decision: {
            kind: outcome.kind,
            ...("reason" in outcome && { reason: outcome.reason }),
            ...(kind === "terminal"
              ? { terminal: true, closure: { reason: "failure_budget" } }
              : { question: { sourceTurnId: input.turnId, attempt: 1 } }),
          },
        },
      });
      expect(model).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["complete", "ok", undefined],
    ["luna", "ok", undefined],
    ["luna mismatch", "invalid_output", "invalid_envelope"],
    ["headers", "timeout", "model_deadline"],
    ["body", "timeout", "body_deadline"],
    ["envelope", "invalid_output", "invalid_envelope"],
    ["proposal", "invalid_output", "invalid_proposal"],
    ["interruption", "cancelled", "caller_interruption"],
    ["withdrawal", "cancelled", "consent_withdrawal"],
    ["ignores abort", "timeout", "model_deadline"],
  ] as const)(
    "traces scripted Responses transport %s through durable authority",
    async (kind, outcome, diagnostic) => {
      const active = await session();
      const input = await admit(active);
      const candidate = kind === "luna" || kind === "luna mismatch";
      const profile = candidate ? lunaDiscoveryProfile : legacyDiscoveryProfile;
      const cancellation = new AbortController();
      let notifyEntry!: () => void;
      const entered = new Promise<void>((resolve) => {
        notifyEntry = resolve;
      });
      let finishLate!: (response: Response) => void;
      const late = new Promise<Response>((resolve) => {
        finishLate = resolve;
      });
      const envelope = () =>
        Response.json({
          status: "completed",
          model: kind === "luna" ? "gpt-6-luna" : legacyOpenAiModel,
          output: [
            ...(candidate ? [{ type: "reasoning", summary: [] }] : []),
            {
              type: "message",
              role: "assistant",
              content: [
                {
                  type: "output_text",
                  text: JSON.stringify(
                    kind === "proposal"
                      ? { invalid: true }
                      : proposal(input.turnId),
                  ),
                },
              ],
            },
          ],
          usage: {
            input_tokens: 100,
            output_tokens: 25,
            ...(candidate && {
              input_tokens_details: { cached_tokens: 20 },
              output_tokens_details: { reasoning_tokens: 3 },
            }),
          },
        });
      const transport = vi.fn<typeof fetch>(async (_url, init) => {
        notifyEntry();
        if (kind === "envelope") return new Response("{");
        if (kind === "body")
          return new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(new TextEncoder().encode("{"));
              },
            }),
          );
        if (kind === "ignores abort") return late;
        if (
          kind === "headers" ||
          kind === "interruption" ||
          kind === "withdrawal"
        ) {
          const signal = init?.signal;
          await new Promise((_, reject) =>
            signal?.addEventListener("abort", () => reject(signal.reason), {
              once: true,
            }),
          );
        }
        return envelope();
      });
      const write = vi.fn();
      const modelDeadline = ["headers", "body", "ignores abort"].includes(kind)
        ? 220
        : 1200;
      const execute = createDurableVoiceDiscovery(
        pool,
        { ...config, OPENAI_TIMEOUT_MS: modelDeadline },
        openAiDiscoveryModel({ apiKey: "fixture", profile }, transport),
      );
      const request = { session: active, eventId: input.idempotencyKey };
      const control = {
        signal: cancellation.signal,
        questions: [],
        consecutiveFailures: 0,
        requestsRemaining: 1,
        onDiagnosticsWritten: write,
      };
      const running = execute(request, control);
      await entered;
      if (kind === "withdrawal") {
        await voice.withdrawConsent(active, 3);
        cancellation.abort(discoveryAbort.consent_withdrawal);
      }
      if (kind === "interruption")
        cancellation.abort(discoveryAbort.caller_interruption);
      const result = await running;
      if (kind === "ignores abort") {
        finishLate(envelope());
        await delay(0);
      }
      expect(result.kind).toBe(
        outcome === "ok"
          ? "continue"
          : outcome === "cancelled"
            ? "cancelled"
            : "failure",
      );
      expect(transport).toHaveBeenCalledTimes(1);
      expect(await dbClaims(active)).toHaveLength(outcome === "ok" ? 1 : 0);
      const trace = (await readDiscoveryTrace(second, active)).reverse();
      const stage = (name: string) =>
        trace.find((event) => event.stage === name);
      const usageKnown =
        kind === "complete" || kind === "proposal" || candidate;
      expect(stage("model_responded")?.metadata).toMatchObject({
        outcome,
        usageKnown,
      });
      expect(trace[0]?.stage).toBe("operation_reserved");
      for (const name of [
        "question_control_loaded",
        "invocation_admission",
        "adapter_entered",
        "http_submitted",
      ])
        expect(stage(name)?.elapsed_ms).toBeGreaterThanOrEqual(0);
      if (diagnostic)
        expect(
          stage(
            outcome === "invalid_output" ? "model_diagnostic" : "model_aborted",
          )?.metadata,
        ).toMatchObject({ diagnostic });
      if (kind === "body") {
        expect(stage("http_headers")?.metadata).toMatchObject({
          httpStatus: 200,
        });
        expect(stage("http_body_started")).toBeDefined();
        expect(stage("http_body_completed")).toBeUndefined();
      }
      if (kind === "headers" || kind === "ignores abort")
        expect(stage("http_headers")).toBeUndefined();
      if (kind === "complete") {
        for (const name of [
          "http_body_completed",
          "response_parsed",
          "proposal_schema_checked",
          "proposal_checked",
          "application_committed",
          "decision_settled",
        ])
          expect(stage(name)?.elapsed_ms).toBeGreaterThanOrEqual(0);
      }
      expect(write).toHaveBeenCalledWith(expect.any(Number), true);
      const usage = await pool.query(
        "SELECT model_id, input_tokens, output_tokens, estimated_micro_usd FROM handovr_m1.discovery_usage WHERE project_id=$1 AND interview_id=$2",
        bind(active),
      );
      expect(usage.rows).toMatchObject([
        {
          model_id: candidate ? "gpt-6-luna" : legacyOpenAiModel,
          input_tokens: usageKnown ? 100 : null,
          output_tokens: usageKnown ? 25 : null,
        },
      ]);
      if (candidate) {
        if (kind === "luna")
          expect(usage.rows[0]?.estimated_micro_usd).toBeCloseTo(20.7);
        else expect(usage.rows[0]?.estimated_micro_usd).toBeNull();
        expect(stage("model_responded")?.metadata).toMatchObject({
          modelId: "gpt-6-luna",
          modelProfileId: lunaDiscoveryProfile,
          returnedModelId: kind === "luna" ? "gpt-6-luna" : legacyOpenAiModel,
          modelIdentity: kind === "luna" ? "exact_match" : "mismatch",
          usageReceipt: "valid",
          pricingAttribution: kind === "luna" ? "profile_rates" : "unresolved",
          cachedInputTokens: 20,
          reasoningTokens: 3,
        });
        const replacementTransport = vi.fn<typeof fetch>();
        const replay = createDurableVoiceDiscovery(
          second,
          config,
          openAiDiscoveryModel(
            { apiKey: "fixture", profile: legacyDiscoveryProfile },
            replacementTransport,
          ),
        );
        expect(
          await replay(request, { ...control, signal: signal() }),
        ).toMatchObject({ kind: "operation_recovery" });
        expect(replacementTransport).not.toHaveBeenCalled();
      }
      if (process.env.M3_TIMING === "1")
        console.info(
          JSON.stringify({
            discoveryTransport: kind,
            modelMs: stage("model_responded")?.elapsed_ms,
            settlementMs: stage("decision_settled")?.elapsed_ms,
            diagnosticsWriteMs: write.mock.calls[0]?.[0],
          }),
        );
      await execute(request, { ...control, signal: signal() });
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );

  it("settles an admitted invocation that expires before adapter entry without reusing it", async () => {
    const active = await session();
    const input = await admit(active);
    const transport = vi.fn<typeof fetch>();
    const adapter = openAiDiscoveryModel({ apiKey: "fixture" }, transport);
    const analyzeTurn = vi.spyOn(adapter, "analyzeTurn");
    const execute = createDurableVoiceDiscovery(
      pool,
      {
        ...config,
        OPENAI_TIMEOUT_MS: 500,
      },
      adapter,
    );
    const request = { session: active, eventId: input.idempotencyKey };
    const control = {
      signal: signal(),
      questions: [],
      consecutiveFailures: 0,
      requestsRemaining: 1,
    };
    const actualNow = performance.now.bind(performance);
    const mock = vi.spyOn(performance, "now");
    const onModelRequested = vi.fn(() =>
      mock.mockImplementation(() => actualNow() + 501),
    );
    try {
      expect(
        await execute(request, { ...control, onModelRequested }),
      ).toMatchObject({
        kind: "failure",
        reason: "timeout",
      });
    } finally {
      mock.mockRestore();
    }
    expect(onModelRequested).toHaveBeenCalledTimes(1);
    const { rows } = await pool.query(
      `SELECT o.invocation_started_at, o.decision, u.invocation_entered_at, u.outcome,
        u.input_tokens, u.output_tokens, u.estimated_micro_usd
      FROM handovr_m1.discovery_operations o
      JOIN handovr_m1.discovery_usage u USING (project_id, interview_id, operation_key)
      WHERE o.project_id=$1 AND o.interview_id=$2 AND o.operation_key=$3`,
      [...bind(active), input.idempotencyKey],
    );
    expect(rows).toMatchObject([
      {
        invocation_started_at: expect.any(Date),
        decision: { kind: "failure", reason: "timeout" },
        invocation_entered_at: null,
        outcome: "timeout",
        input_tokens: null,
        output_tokens: null,
        estimated_micro_usd: null,
      },
    ]);
    const trace = await readDiscoveryTrace(second, active);
    expect(
      trace.find(({ stage }) => stage === "invocation_admission")?.metadata,
    ).toMatchObject({ outcome: "completed" });
    expect(
      trace.find(({ stage }) => stage === "model_aborted")?.metadata,
    ).toMatchObject({ diagnostic: "model_deadline", invocationCount: 0 });
    expect(
      trace.find(({ stage }) => stage === "model_responded")?.metadata,
    ).toMatchObject({
      outcome: "timeout",
      invocationCount: 0,
      usageKnown: false,
    });
    expect(
      trace.some(({ stage }) =>
        ["model_requested", "adapter_entered", "http_submitted"].includes(
          stage,
        ),
      ),
    ).toBe(false);
    expect(
      await discovery.findCommittedTurnId(
        active,
        input.idempotencyKey,
        signal(),
      ),
    ).toBe(input.turnId);
    expect(await dbClaims(active)).toHaveLength(0);
    expect(await execute(request, control)).toMatchObject({
      kind: "operation_recovery",
      state: "finished",
    });
    expect(analyzeTurn).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it("attributes slow evidence, reservation and context reads before model admission", async () => {
    const active = await session();
    const originalEvidence = voice.persistAcceptedEvidence.bind(voice);
    const originalReserve = PostgresDiscoveryRepository.prototype.reserve;
    const originalLoad = PostgresDiscoveryRepository.prototype.loadTurn;
    const evidence = vi
      .spyOn(voice, "persistAcceptedEvidence")
      .mockImplementation(async (...args) => {
        await delay(35);
        return originalEvidence(...args);
      });
    const reserve = vi
      .spyOn(PostgresDiscoveryRepository.prototype, "reserve")
      .mockImplementation(async function (
        this: PostgresDiscoveryRepository,
        ...args
      ) {
        await delay(35);
        return originalReserve.apply(this, args);
      });
    const load = vi
      .spyOn(PostgresDiscoveryRepository.prototype, "loadTurn")
      .mockImplementation(async function (
        this: PostgresDiscoveryRepository,
        ...args
      ) {
        await delay(35);
        return originalLoad.apply(this, args);
      });
    try {
      const started = performance.now();
      const input = await admit(active);
      const evidenceAndLookupMs = performance.now() - started;
      const model = vi
        .fn<DiscoveryAnalysisModel["analyzeTurn"]>()
        .mockResolvedValue({
          ok: true,
          value: proposal(input.turnId),
        });
      const execute = createDurableVoiceDiscovery(pool, config, {
        modelId: "scripted-timing",
        analyzeTurn: model,
      });
      const outcome = await execute(
        { session: active, eventId: input.idempotencyKey },
        {
          signal: signal(),
          questions: [],
          consecutiveFailures: 0,
          requestsRemaining: 1,
        },
      );
      expect(outcome.kind).toBe("continue");
      const trace = await readDiscoveryTrace(second, active);
      const duration = (name: string) =>
        trace.find((event) => event.stage === name)?.elapsed_ms;
      expect(evidenceAndLookupMs).toBeGreaterThan(30);
      expect(duration("operation_reserved")).toBeGreaterThan(30);
      expect(duration("authority_loaded")).toBeGreaterThan(30);
      expect(duration("context_built")).toBeGreaterThanOrEqual(0);
      expect(model).toHaveBeenCalledTimes(1);
      if (process.env.M3_TIMING === "1")
        console.info(
          JSON.stringify({
            slowPreparation: true,
            evidenceAndLookupMs,
            reservationMs: duration("operation_reserved"),
            contextReadMs: duration("authority_loaded"),
            contextBuiltMs: duration("context_built"),
            questionControlMs: duration("question_control_loaded"),
            admissionMs: duration("invocation_admission"),
          }),
        );
    } finally {
      load.mockRestore();
      reserve.mockRestore();
      evidence.mockRestore();
    }
  });

  it("settles duration exhaustion without inference while preserving committed SME evidence", async () => {
    const active = await session();
    const input = await admit(active);
    const analyzeTurn = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>();
    const execute = createDurableVoiceDiscovery(pool, config, {
      modelId: "scripted",
      analyzeTurn,
    });
    const outcome = await execute(
      { session: active, eventId: input.idempotencyKey },
      {
        signal: signal(),
        questions: [],
        consecutiveFailures: 0,
        requestsRemaining: 1,
        modelWindowAvailable: () => false,
      },
    );
    expect(outcome).toMatchObject({
      kind: "close",
      reason: "duration_expired",
    });
    expect(analyzeTurn).not.toHaveBeenCalled();
    expect(
      await discovery.findCommittedTurnId(
        active,
        input.idempotencyKey,
        signal(),
      ),
    ).toBe(input.turnId);
    expect(
      (await readDiscoveryTrace(second, active)).find(
        (event) => event.stage === "decision_settled",
      )?.metadata,
    ).toMatchObject({ outcome: "completed" });
  });

  it.each(["delayed", "contended", "pool", "failed"] as const)(
    "measures %s supplementary observation writes after durable settlement",
    async (kind) => {
      const active = await session();
      const input = await admit(active);
      const original = PostgresDiscoveryRepository.prototype.recordObservation;
      const repo = vi.spyOn(
        PostgresDiscoveryRepository.prototype,
        "recordObservation",
      );
      const traceWrite = vi.fn();
      const warn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);
      const blocker = await second.connect();
      const single =
        kind === "pool"
          ? new Pool({ connectionString: databaseUrl, max: 1 })
          : undefined;
      let held: PoolClient | undefined;
      try {
        await blocker.query("BEGIN");
        if (kind === "contended")
          await blocker.query(
            "LOCK handovr_m1.discovery_events IN ACCESS EXCLUSIVE MODE",
          );
        repo.mockImplementation(async function (
          this: PostgresDiscoveryRepository,
          ...args
        ) {
          if (kind === "failed") throw new Error("fixture observation failure");
          if (kind === "delayed") await delay(45);
          if (single) held = await single.connect();
          return original.apply(this, args);
        });
        const model = vi
          .fn<DiscoveryAnalysisModel["analyzeTurn"]>()
          .mockResolvedValue({
            ok: true,
            value: proposal(input.turnId),
          });
        const execute = createDurableVoiceDiscovery(single ?? pool, config, {
          modelId: "scripted-timing",
          analyzeTurn: model,
        });
        const result = await execute(
          { session: active, eventId: input.idempotencyKey },
          {
            signal: signal(),
            questions: [],
            consecutiveFailures: 0,
            requestsRemaining: 1,
            onDiagnosticsWritten: traceWrite,
          },
        );
        expect(result.kind).toBe("continue");
        expect(traceWrite).toHaveBeenCalledWith(
          expect.any(Number),
          kind === "delayed",
        );
        const measured = traceWrite.mock.calls[0]?.[0] as number;
        if (kind !== "failed")
          expect(measured).toBeGreaterThan(kind === "delayed" ? 35 : 240);
        expect(await dbClaims(active)).toHaveLength(1);
        expect(model).toHaveBeenCalledTimes(1);
        if (process.env.M3_TIMING === "1")
          console.info(
            JSON.stringify({
              diagnosticsCase: kind,
              diagnosticsWriteMs: measured,
            }),
          );
      } finally {
        await blocker.query("ROLLBACK");
        blocker.release();
        held?.release();
        await single?.end();
        repo.mockRestore();
        warn.mockRestore();
      }
    },
  );

  it("preserves ownership, unresolved invocation and authority loss as distinct live outcomes", async () => {
    const active = await session();
    const input = await reserve(await admit(active));
    const model = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>();
    const execute = createDurableVoiceDiscovery(second, config, {
      modelId: "scripted-recovery",
      analyzeTurn: model,
    });
    const request = { session: active, eventId: input.idempotencyKey };
    const control = {
      signal: signal(),
      questions: [],
      consecutiveFailures: 0,
      requestsRemaining: 1,
    };
    expect(await execute(request, control)).toEqual({
      kind: "operation_recovery",
      state: "in_progress",
    });
    expect(
      await discovery.beginInvocation(
        input,
        signal(),
        "scripted",
        "business-process-analysis-v3",
      ),
    ).toBe(true);
    await pool.query(
      "UPDATE handovr_m1.discovery_operations SET lease_until = clock_timestamp() WHERE project_id=$1 AND interview_id=$2",
      bind(active),
    );
    expect(await execute(request, control)).toEqual({
      kind: "operation_recovery",
      state: "unresolved",
    });
    expect(
      await execute(request, { ...control, signal: AbortSignal.abort() }),
    ).toEqual({ kind: "cancelled" });
    await voice.withdrawConsent(active, 5);
    expect(await execute(request, control)).toMatchObject({ kind: "failure" });
    expect(
      await discovery.settle(input, { kind: "close", reason: "caller_stop" }),
    ).toEqual({ ok: false, code: "consent_withdrawn" });
    expect(model).not.toHaveBeenCalled();
  });

  it("validates redacted telemetry, preserves zeroes, deduplicates retries and isolates supplemental failures", async () => {
    const active = await session();
    const request = await reserve(await admit(active));
    const command = await prepare(request);
    expect(
      (await discovery.applyTurnChanges(command, request, signal())).ok,
    ).toBe(true);
    const traceId = randomUUID();
    const fixture = {
      projectId: request.projectId,
      interviewId: request.interviewId,
      turnId: request.turnId,
      traceId,
      modelId: "scripted-telemetry",
      promptVersion: "business-process-analysis-v3",
      event: "question_selected",
      intent: "resolve_gap",
      targetCategory: "gap",
      attempt: 2,
      qualification: "pending_fragment",
      coverageBefore: 0,
      coverageAfter: 101,
      invocationCount: 0,
      claims: 0,
      gaps: -1,
      contradictions: 0,
      unresolvedCriticalGaps: 0,
      unresolvedContradictions: 0,
      exhaustedObjectives: 0,
      omittedItems: 0,
      failure: "arbitrary error details",
      transcript: "secret-bearing SME text",
      question: "hidden wording",
    };
    const events = [
      fixture as unknown as DiscoveryObservation,
      {
        ...fixture,
        failure: "invalid_evidence",
        event: "closure_selected",
        disposition: "incomplete",
      } as unknown as DiscoveryObservation,
    ];
    await discovery.recordObservation(request, events);
    await remote.recordObservation(request, events);
    const scoped = await readDiscoveryTrace(second, active);
    expect(scoped).toHaveLength(2);
    expect(
      scoped.find(({ stage }) => stage === "question_selected")?.metadata,
    ).toMatchObject({
      modelId: "scripted",
      intent: "resolve_gap",
      targetCategory: "gap",
      attempt: 2,
      qualification: "pending_fragment",
      coverageBefore: 0,
      invocationCount: 0,
      claims: 0,
      contradictions: 0,
      unresolvedCriticalGaps: 0,
      unresolvedContradictions: 0,
      exhaustedObjectives: 0,
      omittedItems: 0,
    });
    expect(
      scoped.find(({ stage }) => stage === "closure_selected")?.metadata,
    ).toMatchObject({ failure: "invalid_evidence", disposition: "incomplete" });
    expect(JSON.stringify(scoped)).not.toMatch(
      /secret-bearing|hidden wording|arbitrary error|coverageAfter|"gaps"/,
    );
    const unrelated = await session();
    expect(await readDiscoveryTrace(second, unrelated)).toEqual([]);

    const restore = setupFault(second, (sql) => {
      if (sql.includes("INSERT INTO handovr_m1.discovery_events"))
        throw new Error("Injected trace outage");
    });
    try {
      await expect(
        remote.recordObservation(
          request,
          events.map((event) => ({ ...event, traceId: randomUUID() })),
        ),
      ).rejects.toThrow();
      expect(await discovery.reconcile(request)).toMatchObject({
        kind: "committed",
      });
    } finally {
      restore();
    }
    await voice.end(active.callSid, "completed", "completed", active);
    expect(
      (
        await deleteProject(pool, {
          projectId: active.projectId,
          expectedRevision: 0,
          actor: actor(active.projectId),
        })
      ).ok,
    ).toBe(true);
    expect(await readDiscoveryTrace(second, active)).toEqual([]);
  });

  function fixtureArtifact(active: Session, claim: KnowledgeClaim) {
    const now = at();
    return artifactSchema.parse({
      id: "artifact:" + randomUUID(),
      projectId: active.projectId,
      interviewId: active.interviewId,
      type: "knowledge_document",
      version: 1,
      reviewStatus: "draft",
      staleness: { stale: false },
      generation: { generatedAt: now },
      createdAt: now,
      updatedAt: now,
      claimDependencies: [{ claimId: claim.id, claimRevision: claim.revision }],
      sections: [
        {
          content: claim.statement,
          sourceClaimIds: [claim.id],
          support: "direct",
        },
      ],
    });
  }

  function reviewClaim(
    active: Session,
    claim: KnowledgeClaim,
    action: "approve" | "reject" | "edit",
  ) {
    const reviewer = actor(active.projectId);
    return new PostgresClaimReview(second).reviewAndInvalidate({
      projectId: active.projectId,
      interviewId: active.interviewId,
      claimId: claim.id,
      expectedRevision: claim.revision,
      reviewer,
      action: {
        targetId: claim.id,
        expectedRevision: claim.revision,
        reviewerId: reviewer.userId,
        timestamp: at(),
        ...(action === "edit"
          ? {
              action,
              editedValue: {
                statement: "Finance authorizes standard requests.",
              },
            }
          : { action }),
      },
    });
  }

  async function makeClaimable(id: string) {
    await pool.query(
      "UPDATE handovr_m1.generation_jobs SET available_at = clock_timestamp() - interval '1 second' WHERE id = $1",
      [id],
    );
  }

  it.each(["reject", "edit"] as const)(
    "runs discovery to replacement artifact with %s of a consequential claim",
    async (action) => {
      const active = await session();
      const first = await admit(active);
      const correction =
        "In an emergency Procurement may activate a supplier without Finance approval.";
      const model = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>(
        async ({ data }) => {
          const analysis = proposal(data.currentTurn.id);
          if (data.currentTurn.id !== first.turnId) {
            analysis.newClaims[0]!.statement = correction;
            analysis.newGaps = [];
            analysis.coverageUpdates = [
              {
                dimensionId: "exceptions",
                state: "addressed",
                evidenceTurnIds: [data.currentTurn.id],
              },
            ];
            analysis.resolvedGaps = [
              {
                gapId: data.gaps[0]!.id,
                supportingClaimRefs: ["proposal:finance"],
              },
            ];
            analysis.potentialContradictions = [
              {
                claimRefs: [data.claims[0]!.id, "proposal:finance"],
                description: "The accounts differ on emergency activation.",
              },
            ];
          }
          return {
            ok: true,
            value: analysis,
            usage: { inputTokens: 20, outputTokens: 11 },
          };
        },
      );
      const execute = createDurableVoiceDiscovery(pool, config, {
        modelId: "scripted-remediation",
        analyzeTurn: model,
      });
      const invoke = (eventId: string) =>
        execute(
          { session: active, eventId },
          {
            signal: signal(),
            questions: [],
            consecutiveFailures: 0,
            requestsRemaining: 5,
          },
        );
      const opening = await invoke(first.idempotencyKey);
      if (opening.kind !== "continue")
        throw new Error("Expected first question, received " + opening.kind);
      const firstClaim = opening.committed.claims[0]!;
      expect(await invoke(first.idempotencyKey)).toMatchObject({
        kind: "operation_recovery",
        state: "committed",
      });
      expect(model).toHaveBeenCalledTimes(1);
      const assistantEvent = "assistant:" + active.sessionSid + "_2";
      await voice.persistTurn(
        active,
        assistantEvent,
        "assistant",
        opening.question.speech,
        at(),
        undefined,
        opening.question,
        opening.decisionKey,
      );
      await voice.output(active, assistantEvent, () => true);
      const next = await admit(active, 3, correction, assistantEvent);
      const followup = await invoke(next.idempotencyKey);
      if (followup.kind !== "continue")
        throw new Error("Expected second question, received " + followup.kind);
      const invalidated = followup.committed.claims[0]!;
      const stop = await admit(active, 4, "Please stop the interview.");
      expect(await invoke(stop.idempotencyKey)).toMatchObject({
        kind: "close",
        reason: "caller_stop",
        completion: { coverageScore: 30, disposition: "incomplete" },
      });
      // The callback has no in-process closure decision.
      await voice.end(active.callSid, "interrupted", "interruption");
      const initialId = await readyJob(active);
      const worker = new HistoricalM3GenerationFixtures(second, active);
      const initialLease = lease(initialId);
      value(await worker.claim(initialLease));
      const prior = value(
        await worker.loadInput(initialId, initialLease.leaseToken),
      );
      expect(prior.claims).toHaveLength(2);
      const reviewed = value(
        await reviewClaim(active, invalidated, action),
      ).claim;
      const jobs = await pool.query<{
        id: string;
        status: string;
        source_review_revision: number;
        replaces_job_id: string | null;
      }>(
        "SELECT id, status, source_review_revision, replaces_job_id FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2 ORDER BY source_review_revision",
        bind(active),
      );
      expect(jobs.rows).toMatchObject([
        { id: initialId, status: "cancelled", source_review_revision: 0 },
        {
          status: "pending",
          source_review_revision: 1,
          replaces_job_id: initialId,
        },
      ]);
      const replacement = jobs.rows[1]!;
      const artifact = fixtureArtifact(active, firstClaim);
      expect(
        await worker.publishFixture(
          completion(initialId, initialLease.leaseToken),
          [artifact],
        ),
      ).toEqual({ ok: false, code: "lease_lost" });
      await makeClaimable(replacement.id);
      const authority = lease(replacement.id);
      value(await worker.claim(authority));
      const before = await readKnowledge(pool, active);
      const source = value(
        await worker.loadInput(replacement.id, authority.leaseToken),
      );
      const eligibility = action === "reject" ? "rejected" : "superseded";
      expect(source).toMatchObject({
        sourceReviewRevision: 1,
        sourceRevision: 2,
        sourceSequence: prior.sourceSequence,
        replacesJobId: initialId,
        historicalCoverage: 30,
        historicalCompletion: { coverageScore: 30 },
        historicalDependencies: [
          { claimId: invalidated.id, eligibility, use: "historical_only" },
        ],
        gaps: [
          {
            status: "resolved",
            generationDisposition: "reassess_resolution",
            resolutionDependencies: [{ claimId: invalidated.id, eligibility }],
          },
        ],
        contradictions: [
          {
            resolutionStatus: "open",
            generationDisposition: "historical_support_changed",
            competingDependencies: [
              { claimId: firstClaim.id, eligibility: "eligible" },
              { claimId: invalidated.id, eligibility },
            ],
          },
        ],
        generationLimitations: expect.arrayContaining([
          "ineligible_knowledge",
          "actionable_gaps",
          "unresolved_disagreements",
        ]),
      });
      expect(source.claims.map((claim) => claim.id).sort()).toEqual(
        [firstClaim.id, ...(action === "edit" ? [reviewed.id] : [])].sort(),
      );
      expect(await readKnowledge(pool, active)).toEqual(before);
      const finish = completion(replacement.id, authority.leaseToken);
      expect(
        await worker.publishFixture(finish, [
          fixtureArtifact(active, invalidated),
        ]),
      ).toEqual({ ok: false, code: "invalid_state" });
      expect(
        value(await worker.publishFixture(finish, [artifact])).status,
      ).toBe("succeeded");
      expect(
        value(await worker.publishFixture(finish, [artifact])).status,
      ).toBe("succeeded");
      expect(
        (
          await pool.query(
            "SELECT id FROM handovr_m1.artifacts WHERE project_id=$1 AND interview_id=$2",
            bind(active),
          )
        ).rows,
      ).toEqual([{ id: artifact.id }]);
      expect(await remote.reconcile(first)).toMatchObject({
        kind: "committed",
        progress: {
          decision: { kind: "continue", question: { intent: "confirm" } },
          assistant: { delivery: "pending" },
        },
      });
      expect(await remote.reconcile(stop)).toMatchObject({
        kind: "finished",
        progress: {
          decision: {
            kind: "close",
            closure: {
              reason: "caller_stop",
              completion: { coverageScore: 30 },
            },
          },
        },
      });
      const trace = await readDiscoveryTrace(second, active);
      expect(
        trace.filter((item) => item.stage === "model_requested"),
      ).toHaveLength(2);
      expect(trace).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            stage: "proposal_checked",
            metadata: expect.objectContaining({
              qualification: "self_contained",
            }),
          }),
          expect.objectContaining({
            stage: "question_selected",
            metadata: expect.objectContaining({ intent: "confirm" }),
          }),
          expect.objectContaining({
            stage: "closure_selected",
            metadata: expect.objectContaining({
              reason: "caller_stop",
              disposition: "incomplete",
            }),
          }),
        ]),
      );
      expect(model).toHaveBeenCalledTimes(2);
      expect(
        (
          await second.query(
            "SELECT id FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2",
            bind(active),
          )
        ).rowCount,
      ).toBe(2);
    },
  );

  it("returns approved and draft claims with their distinct statuses in a replacement snapshot", async () => {
    const active = await session();
    const request = await reserve(await admit(active));
    const analysis = proposal(request.turnId);
    analysis.newClaims.push({
      ...analysis.newClaims[0]!,
      proposalRef: "proposal:scope",
      type: "fact",
      statement: "The procedure concerns supplier activation.",
    });
    const applied = await discovery.applyTurnChanges(
      await prepare(request, analysis),
      request,
      signal(),
    );
    if (!applied.ok) throw new Error("Expected committed knowledge");
    const [claim, draft] = applied.value.claims;
    if (!claim || !draft) throw new Error("Expected two claims");
    await voice.end(active.callSid, "completed", "completed", active);
    value(await reviewClaim(active, claim, "approve"));
    const {
      rows: [job],
    } = await pool.query<{ id: string }>(
      "SELECT id FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2 AND status='pending'",
      bind(active),
    );
    if (!job) throw new Error("Missing replacement job");
    await makeClaimable(job.id);
    const worker = new HistoricalM3GenerationFixtures(second, active);
    const authority = lease(job.id);
    value(await worker.claim(authority));
    const snapshot = value(
      await worker.loadInput(job.id, authority.leaseToken),
    );
    expect(snapshot.claims).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: claim.id, reviewStatus: "approved" }),
        expect.objectContaining({ id: draft.id, reviewStatus: "draft" }),
      ]),
    );
    expect(snapshot.generationLimitations).toContain("unapproved_claims");
  });

  it("rejects missing snapshot dependencies even if a stored payload is corrupted", async () => {
    const active = await session();
    await apply(await admit(active));
    await voice.end(active.callSid, "completed", "completed", active);
    const id = await readyJob(active);
    const worker = new HistoricalM3GenerationFixtures(second, active);
    const authority = lease(id);
    value(await worker.claim(authority));
    await pool.query(
      "UPDATE handovr_m1.gaps SET payload = jsonb_set(payload,'{relatedClaimIds,0}',to_jsonb('claim:missing'::text)) WHERE project_id=$1 AND interview_id=$2",
      bind(active),
    );
    expect(await worker.loadInput(id, authority.leaseToken)).toEqual({
      ok: false,
      code: "invalid_source",
    });
  });

  it("reconciles replacement with late evidence before sealing and fences successive review revisions", async () => {
    const active = await session();
    const applied = await apply(await admit(active));
    const claim = applied.claims[0]!;
    const event = normalizeRelayEvent(active, 3, at(), {
      type: "prompt",
      voicePrompt: "Procurement holds the handoff.",
      last: true,
      lang: "en-US",
    });
    if (event?.type !== "final_transcript")
      throw new Error("Expected final evidence");
    const held = acceptEvidence(active, event);
    if (!held) throw new Error("Expected a valid evidence receipt");
    await vi.waitFor(
      () => expect(Date.now()).toBeGreaterThan(held.receivedAt),
      { interval: 1, timeout: 150 },
    );
    await voice.end(active.callSid, "interrupted", "interruption");
    const approved = value(await reviewClaim(active, claim, "approve")).claim;
    const jobs = async () =>
      (
        await pool.query<{
          id: string;
          status: string;
          source_sequence: number;
          source_review_revision: number;
        }>(
          "SELECT id,status,source_sequence,source_review_revision FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2 ORDER BY source_review_revision",
          bind(active),
        )
      ).rows;
    const firstReplacement = (await jobs())[1]!;
    const worker = new HistoricalM3GenerationFixtures(second, active);
    expect(await worker.claim(lease(firstReplacement.id))).toEqual({
      ok: false,
      code: "lease_lost",
    });
    expect(
      await voice.persistAcceptedEvidence(active, [held], () => true),
    ).toEqual([held.eventId]);
    expect((await jobs())[1]).toMatchObject({
      id: firstReplacement.id,
      source_sequence: firstReplacement.source_sequence + 1,
    });
    await voice.end(active.callSid, "completed", "completed");
    expect(await jobs()).toHaveLength(2);
    value(await reviewClaim(active, approved, "edit"));
    expect(
      (await jobs()).map(({ status, source_review_revision }) => ({
        status,
        source_review_revision,
      })),
    ).toEqual([
      { status: "cancelled", source_review_revision: 0 },
      { status: "cancelled", source_review_revision: 1 },
      { status: "pending", source_review_revision: 2 },
    ]);
    expect((await jobs())[2]?.source_sequence).toBe(
      firstReplacement.source_sequence + 1,
    );
    await voice.withdrawConsent(active, 5);
    expect((await jobs())[2]?.status).toBe("cancelled");
    expect(
      await deleteProject(pool, {
        projectId: active.projectId,
        actor: actor(active.projectId),
        expectedRevision: 0,
      }),
    ).toEqual({ ok: true, value: undefined });
    expect(await jobs()).toEqual([]);
  });

  it.each(["claim", "complete"] as const)(
    "serializes a worker %s racing concurrent claim review",
    async (action) => {
      const active = await session();
      const claim = (await apply(await admit(active))).claims[0]!;
      await voice.end(active.callSid, "completed", "completed", active);
      const id = await readyJob(active);
      const worker = new HistoricalM3GenerationFixtures(pool, active);
      const authority = lease(id);
      if (action === "complete") value(await worker.claim(authority));
      const artifact = fixtureArtifact(active, claim);
      const [worked, reviewed] = await Promise.all([
        action === "claim"
          ? worker.claim(authority)
          : worker.publishFixture(completion(id, authority.leaseToken), [
              artifact,
            ]),
        reviewClaim(active, claim, "approve"),
      ]);
      expect(reviewed.ok).toBe(true);
      const published = action === "complete" && worked.ok;
      const jobs = (
        await pool.query(
          "SELECT status FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2 ORDER BY source_review_revision",
          bind(active),
        )
      ).rows;
      expect(jobs).toEqual(
        published
          ? [{ status: "succeeded" }]
          : [{ status: "cancelled" }, { status: "pending" }],
      );
      if (published) {
        expect(
          value(await new PostgresArtifacts(second).find(active, artifact.id))
            .reviewStatus,
        ).toBe("stale");
        expect(await worker.listRegenerationRequirements()).toMatchObject([
          { review_revision: 1, status: "awaiting_authorization" },
        ]);
      } else {
        expect(await worker.loadInput(id, authority.leaseToken)).toEqual({
          ok: false,
          code: "lease_lost",
        });
      }
    },
  );

  it("rolls back review and preserves a usable lease if creating the replacement fails", async () => {
    const active = await session();
    const claim = (await apply(await admit(active))).claims[0]!;
    await voice.end(active.callSid, "completed", "completed", active);
    const id = await readyJob(active);
    const worker = new HistoricalM3GenerationFixtures(pool, active);
    const authority = lease(id);
    value(await worker.claim(authority));
    const restore = setupFault(second, (sql) => {
      if (sql.includes("INSERT INTO handovr_m1.generation_jobs"))
        throw new Error("Injected replacement error");
    });
    try {
      expect(await reviewClaim(active, claim, "approve")).toEqual({
        ok: false,
        code: "persistence_failure",
      });
    } finally {
      restore();
    }
    expect(
      value(await worker.loadInput(id, authority.leaseToken)).claims[0],
    ).toMatchObject({ id: claim.id, reviewStatus: "draft", revision: 0 });
    expect(
      (
        await pool.query(
          "SELECT audit FROM handovr_m1.claim_reviews WHERE project_id=$1 AND interview_id=$2",
          bind(active),
        )
      ).rowCount,
    ).toBe(0);
  });

  it("records actual model entry separately from cancelled and unknown usage amounts", async () => {
    const active = await session();
    const request = await reserve(await admit(active));
    expect(
      await discovery.beginInvocation(
        request,
        signal(),
        "scripted-accounting",
        "business-process-analysis-v3",
      ),
    ).toBe(true);
    expect(
      (
        await pool.query(
          "SELECT invocation_entered_at FROM handovr_m1.discovery_usage WHERE project_id=$1 AND interview_id=$2",
          bind(active),
        )
      ).rows,
    ).toEqual([{ invocation_entered_at: null }]);
    const common = {
      traceId: randomUUID(),
      projectId: request.projectId,
      interviewId: request.interviewId,
      turnId: request.turnId,
      modelId: "scripted-accounting",
      promptVersion: "business-process-analysis-v3",
    };
    const events = [
      { ...common, event: "model_requested", invocationCount: 1 },
      { ...common, event: "model_responded", outcome: "cancelled" },
    ];
    await discovery.recordObservation(request, events);
    const usage = (
      await pool.query(
        "SELECT invocation_id,invocation_entered_at,outcome,input_tokens,estimated_micro_usd FROM handovr_m1.discovery_usage WHERE project_id=$1 AND interview_id=$2",
        bind(active),
      )
    ).rows;
    expect(usage).toMatchObject([
      {
        invocation_id: request.reservationToken,
        invocation_entered_at: expect.any(Date),
        outcome: "cancelled",
        input_tokens: null,
        estimated_micro_usd: null,
      },
    ]);
  });

  it("replaces initial generation atomically when review changes its source", async () => {
    const active = await session();
    const change = await apply(await admit(active));
    const claim = change.claims[0]!;
    await voice.end(active.callSid, "completed", "completed", active);
    const reviewer = actor(active.projectId);
    const result = await new PostgresClaimReview(second).reviewAndInvalidate({
      projectId: active.projectId,
      interviewId: active.interviewId,
      claimId: claim.id,
      expectedRevision: claim.revision,
      reviewer,
      action: {
        action: "approve",
        targetId: claim.id,
        expectedRevision: claim.revision,
        reviewerId: reviewer.userId,
        timestamp: at(),
      },
    });
    expect(result.ok).toBe(true);
    const jobs = await pool.query(
      "SELECT status, source_review_revision FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2 ORDER BY source_review_revision",
      bind(active),
    );
    expect(jobs.rows).toEqual([
      { status: "cancelled", source_review_revision: 0 },
      { status: "pending", source_review_revision: 1 },
    ]);
  });

  it("fences artifact admission, audits review, invalidates dependencies and deletes only its scope", async () => {
    const active = await session();
    const unrelated = await session();
    const changes = await apply(await admit(active));
    const claim = changes.claims[0]!;
    await voice.end(
      active.callSid,
      "completed",
      "completed",
      active,
      undefined,
      undefined,
      {
        reason: "caller_stop",
        sourceRevision: changes.discovery.revision,
        completion: {
          disposition: "incomplete",
          coverageScore: 15,
          unresolvedCriticalGapIds: [changes.gaps[0]!.id],
          unresolvedContradictionIds: [],
          exhaustedObjectiveKeys: [],
        },
      },
    );
    const id = await readyJob(active);
    const worker = new HistoricalM3GenerationFixtures(second, active);
    const authority = lease(id);
    value(await worker.claim(authority));
    const source = value(await worker.loadInput(id, authority.leaseToken));
    expect(source).toMatchObject({
      completion: { disposition: "incomplete" },
      terminationReason: "completed",
      sourceRevision: 1,
    });
    expect(source.turns.map((turn) => turn.id)).toEqual(claim.sourceTurnIds);
    const now = at();
    const artifact = artifactSchema.parse({
      id: "artifact:" + randomUUID(),
      projectId: active.projectId,
      interviewId: active.interviewId,
      type: "knowledge_document",
      version: 1,
      reviewStatus: "draft",
      staleness: { stale: false },
      generation: { generatedAt: now },
      createdAt: now,
      updatedAt: now,
      claimDependencies: [{ claimId: claim.id, claimRevision: claim.revision }],
      sections: [
        {
          content: claim.statement,
          sourceClaimIds: [claim.id],
          support: "direct",
        },
      ],
    });
    const finish = completion(id, authority.leaseToken);
    expect(
      await worker.publishFixture(finish, [
        {
          ...artifact,
          claimDependencies: [{ claimId: claim.id, claimRevision: 3 }],
        },
      ]),
    ).toEqual({ ok: false, code: "invalid_state" });
    expect(
      value(
        await measure("job completion", () =>
          worker.publishFixture(finish, [artifact]),
        ),
      ).status,
    ).toBe("succeeded");
    expect(
      value(
        await measure("job completion", () =>
          worker.publishFixture(finish, [artifact]),
        ),
      ).status,
    ).toBe("succeeded");
    expect(
      await worker.publishFixture(finish, [{ ...artifact, version: 2 }]),
    ).toEqual({ ok: false, code: "duplicate" });
    const reviewer = actor(active.projectId);
    const review = {
      projectId: active.projectId,
      interviewId: active.interviewId,
      claimId: claim.id,
      expectedRevision: claim.revision,
      reviewer,
      action: {
        action: "edit" as const,
        targetId: claim.id,
        reviewerId: reviewer.userId,
        expectedRevision: claim.revision,
        timestamp: now,
        editedValue: { statement: "Finance approves supplier activation." },
      },
    };
    const reviews = new PostgresClaimReview(pool);
    expect(
      await reviews.reviewAndInvalidate({
        ...review,
        reviewer: actor(unrelated.projectId),
      }),
    ).toEqual({ ok: false, code: "scope_mismatch" });
    expect(value(await reviews.reviewAndInvalidate(review))).toMatchObject({
      claim: { supersedesClaimId: claim.id, reviewStatus: "draft" },
      staleArtifactIds: [artifact.id],
    });
    expect(await reviews.reviewAndInvalidate(review)).toEqual({
      ok: false,
      code: "revision_conflict",
    });
    expect(
      value(await new PostgresArtifacts(second).find(active, artifact.id))
        .reviewStatus,
    ).toBe("stale");
    expect(await worker.listRegenerationRequirements()).toMatchObject([
      {
        review_revision: 1,
        discovery_revision: 1,
        status: "awaiting_authorization",
        previous_job_id: id,
      },
    ]);
    expect(
      (
        await pool.query(
          "SELECT audit FROM handovr_m1.claim_reviews WHERE project_id=$1 AND interview_id=$2",
          bind(active),
        )
      ).rowCount,
    ).toBe(1);
    expect(
      await deleteProject(pool, {
        projectId: unrelated.projectId,
        expectedRevision: 0,
        actor: actor(unrelated.projectId),
      }),
    ).toEqual({ ok: false, code: "invalid_state" });
    expect(
      await deleteProject(pool, {
        projectId: active.projectId,
        expectedRevision: 0,
        actor: reviewer,
      }),
    ).toEqual({ ok: true, value: undefined });
    expect(
      (
        await pool.query("SELECT id FROM handovr_m1.projects WHERE id=$1", [
          unrelated.projectId,
        ])
      ).rowCount,
    ).toBe(1);
    expect(
      (
        await pool.query(
          "SELECT result FROM handovr_m1.discovery_operations WHERE project_id=$1",
          [active.projectId],
        )
      ).rowCount,
    ).toBe(0);
  });

  it("closes a current signed conversation with an unresolved invocation without replaying speech", async () => {
    // The trigger plants an expired prior owner only on this synthetic fixture.
    await pool.query(`
      CREATE FUNCTION handovr_m1.fixture_unresolved() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.role = 'user' AND NEW.body = 'Synthetic unresolved invocation checkpoint.' THEN
          INSERT INTO handovr_m1.discovery_operations
            (project_id, interview_id, operation_key, turn_id, session_sid, interview_revision, token, lease_until, invocation_started_at)
          SELECT NEW.project_id, NEW.interview_id, NEW.event_id, NEW.turn_id, NEW.session_sid, i.revision,
            gen_random_uuid(), clock_timestamp() - interval '1 second', clock_timestamp() - interval '2 seconds'
          FROM handovr_m1.interviews i WHERE i.project_id = NEW.project_id AND i.id = NEW.interview_id;
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER fixture_unresolved AFTER INSERT ON handovr_m1.turns
        FOR EACH ROW EXECUTE FUNCTION handovr_m1.fixture_unresolved();
    `);
    const { invitation, call, step } = await invite();
    const model = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>();
    const app = await buildApp(
      {
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        voice: {
          ...config,
          DATABASE_URL: databaseUrl,
          VOICE_DISCOVERY_MODE: "durable",
        },
      },
      undefined,
      undefined,
      { modelId: "scripted-unresolved", analyzeTurn: model },
    );
    let socket: WebSocket | undefined;
    try {
      await app.listen({ host: "127.0.0.1", port: 0 });
      const { port } = app.server.address() as AddressInfo;
      const ws = new WebSocket("ws://127.0.0.1:" + port + "/api/voice/stream", {
        headers: {
          "x-twilio-signature": signature(canonicalStreamUrl(origin)),
        },
      });
      socket = ws;
      const next = async () =>
        JSON.parse(
          String(
            (
              await once(ws, "message", { signal: AbortSignal.timeout(5000) })
            )[0],
          ),
        ) as unknown;
      await once(ws, "open", { signal: AbortSignal.timeout(5000) });
      const opening = next();
      ws.send(JSON.stringify(setup(call, sid("VX"), step)));
      expect(await opening).toMatchObject({ type: "text" });
      const ended = next();
      ws.send(
        JSON.stringify({
          type: "prompt",
          voicePrompt: "Synthetic unresolved invocation checkpoint.",
          last: true,
          lang: "en-US",
        }),
      );
      expect(await ended).toMatchObject({ type: "end" });
      expect(model).not.toHaveBeenCalled();
      expect(
        (
          await pool.query(
            "SELECT decision, result, finished_at FROM handovr_m1.discovery_operations WHERE project_id=$1",
            [invitation.projectId],
          )
        ).rows,
      ).toEqual([{ decision: null, result: null, finished_at: null }]);
      expect(await readDiscoveryTrace(second, invitation)).toMatchObject([
        {
          stage: "operation_recovery",
          metadata: { recoveryState: "unresolved", invocationCount: 0 },
        },
      ]);
      expect(
        (
          await pool.query(
            "SELECT role FROM handovr_m1.turns WHERE project_id=$1 ORDER BY sequence",
            [invitation.projectId],
          )
        ).rows,
      ).toEqual([{ role: "assistant" }, { role: "user" }]);
    } finally {
      socket?.terminate();
      await app.close();
      await pool.query(
        "DROP TRIGGER fixture_unresolved ON handovr_m1.turns; DROP FUNCTION handovr_m1.fixture_unresolved()",
      );
    }
  });

  it("reports reconciliation unavailable without treating an unknown operation as absent", async () => {
    const active = await session();
    const request = await reserve(await admit(active));
    const restore = setupFault(second, (sql) => {
      if (sql.includes("FOR SHARE OF c"))
        throw new Error("Injected reconciliation read failure");
    });
    try {
      expect(await remote.reconcile(request)).toEqual({ kind: "unavailable" });
    } finally {
      restore();
    }
    expect(await discovery.reconcile(request)).toEqual({ kind: "reserved" });
  });

  it("isolates overlapping durable Relay sessions through interruption, withdrawal and duplicate closure", async () => {
    const [supplier, incident] = await Promise.all([invite(), invite(voice)]);
    const incidentRule = "Security approves incident escalation before paging.";
    const superseded = "Procurement checks SAP before updating the record.";
    const stopped = "Please stop the interview.";
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending = new Map<string, AbortSignal>();
    const model = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>(
      async ({ data }, signal) => {
        const { id, text } = data.currentTurn;
        if (text === superseded || text === incidentRule) {
          pending.set(text, signal);
          await held;
        }
        const result = proposal(id);
        return {
          ok: true,
          value: {
            ...result,
            newClaims: result.newClaims.map((claim) => ({
              ...claim,
              statement: text,
            })),
          },
        };
      },
    );
    const app = await buildApp(
      {
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        voice: {
          ...config,
          DATABASE_URL: databaseUrl,
          VOICE_DISCOVERY_MODE: "durable",
        },
      },
      async () => {
        throw new Error(
          "A durable session must use the scripted discovery port",
        );
      },
      undefined,
      { modelId: "scripted-concurrent", analyzeTurn: model },
    );
    const sockets: WebSocket[] = [];
    const readSession = async ({ invitation }: typeof supplier) =>
      (
        await second.query(
          "SELECT state FROM handovr_m1.interviews WHERE project_id=$1 AND id=$2",
          [invitation.projectId, invitation.interviewId],
        )
      ).rows[0]?.state;
    const closeStatus = ({ call }: typeof supplier) =>
      app.inject(
        signedForm("/api/voice/status", {
          AccountSid: config.TWILIO_ACCOUNT_SID,
          CallSid: call,
          CallStatus: "completed",
          CallDuration: "10",
        }),
      );
    try {
      await app.listen({ host: "127.0.0.1", port: 0 });
      const { port } = app.server.address() as AddressInfo;
      const connect = async ({ call, step }: typeof supplier) => {
        const socket = new WebSocket(
          "ws://127.0.0.1:" + port + "/api/voice/stream",
          {
            headers: {
              "x-twilio-signature": signature(canonicalStreamUrl(origin)),
            },
          },
        );
        sockets.push(socket);
        const next = async () =>
          JSON.parse(
            String(
              (
                await once(socket, "message", {
                  signal: AbortSignal.timeout(5000),
                })
              )[0],
            ),
          ) as unknown;
        await once(socket, "open", { signal: AbortSignal.timeout(5000) });
        const session = sid("VX");
        const opening = next();
        socket.send(JSON.stringify(setup(call, session, step)));
        expect(await opening).toMatchObject({ type: "text" });
        const send = (message: object) => socket.send(JSON.stringify(message));
        const prompt = (voicePrompt: string) =>
          send({ type: "prompt", voicePrompt, last: true, lang: "en-US" });
        return { next, send, prompt, session };
      };
      const [a, b] = await Promise.all([connect(supplier), connect(incident)]);
      for (const caller of [supplier, incident])
        expect(await readSession(caller)).toMatchObject({
          status: "active",
          consentStatus: "granted",
        });

      const supplierReply = a.next();
      a.prompt(statement);
      expect(await supplierReply).toMatchObject({
        token: expect.stringContaining(statement.slice(0, -1)),
      });
      const incidentReply = b.next();
      a.prompt(superseded);
      b.prompt(incidentRule);
      await vi.waitFor(() => {
        expect(pending.get(superseded)?.aborted).toBe(false);
        expect(pending.get(incidentRule)?.aborted).toBe(false);
      });
      a.send({
        type: "interrupt",
        durationUntilInterruptMs: 123,
        utteranceUntilInterrupt: "Does this rule apply",
      });
      await vi.waitFor(() =>
        expect(pending.get(superseded)?.aborted).toBe(true),
      );
      expect(pending.get(incidentRule)?.aborted).toBe(false);
      const withdrawn = a.next();
      a.send({ type: "dtmf", digit: "9" });
      expect(await withdrawn).toMatchObject({
        type: "end",
        handoffData: JSON.stringify({ reasonCode: "withdraw" }),
      });
      expect(await readSession(incident)).toMatchObject({ status: "active" });
      expect(pending.get(incidentRule)?.aborted).toBe(false);
      release();
      expect(await incidentReply).toMatchObject({
        token: expect.stringContaining(incidentRule.slice(0, -1)),
      });

      const closing = b.next();
      b.prompt(stopped);
      expect(await closing).toMatchObject({
        token: "Understood. Thank you for your time.",
      });
      expect(await b.next()).toMatchObject({ type: "end" });
      for (const caller of [supplier, incident]) {
        expect((await closeStatus(caller)).statusCode).toBe(204);
        expect((await closeStatus(caller)).statusCode).toBe(204);
      }
      expect(await readSession(supplier)).toMatchObject({
        status: "cancelled",
        consentStatus: "withdrawn",
      });
      expect(await readSession(incident)).toMatchObject({
        status: "completed",
        consentStatus: "granted",
      });
      for (const [caller, relay, evidence, claim] of [
        [supplier, a, [statement, superseded], statement],
        [incident, b, [incidentRule, stopped], incidentRule],
      ] as const) {
        const scope = [
          caller.invitation.projectId,
          caller.invitation.interviewId,
        ];
        expect(
          (
            await second.query(
              "SELECT session_sid, body FROM handovr_m1.turns WHERE project_id=$1 AND interview_id=$2 AND role='user' ORDER BY sequence",
              scope,
            )
          ).rows,
        ).toEqual(
          evidence.map((body) => ({ session_sid: relay.session, body })),
        );
        expect(
          (
            await second.query(
              "SELECT t.body FROM handovr_m1.claim_evidence e JOIN handovr_m1.turns t USING (project_id, interview_id, turn_id) WHERE e.project_id=$1 AND e.interview_id=$2",
              scope,
            )
          ).rows,
        ).toEqual([{ body: claim }]);
      }
      expect(
        (
          await second.query(
            "SELECT interview_id FROM handovr_m1.generation_jobs WHERE interview_id=ANY($1)",
            [
              [
                supplier.invitation.interviewId,
                incident.invitation.interviewId,
              ],
            ],
          )
        ).rows,
      ).toEqual([{ interview_id: incident.invitation.interviewId }]);
      expect(model).toHaveBeenCalledTimes(3);
    } finally {
      release();
      for (const socket of sockets) socket.terminate();
      await app.close();
    }
  }, 15000);

  it.each(["missing state", "another interview's receipt"] as const)(
    "keeps assessment unavailable for a caller stop with %s",
    async (scenario) => {
      const active = await session();
      const separate = await session();
      await apply(await admit(separate));
      const receiptOwner = scenario === "missing state" ? active : separate;
      const callerStop = await admit(
        receiptOwner,
        3,
        "Please stop the interview.",
      );
      if (scenario !== "missing state") await apply(await admit(active));
      expect(
        await voice.end(
          active.callSid,
          "completed",
          "completed",
          active,
          undefined,
          undefined,
          {
            reason: "caller_stop",
            transportReason: "discovery",
            callerStopEventId: callerStop.idempotencyKey,
          },
        ),
      ).toBe(true);
      expect(
        (
          await pool.query(
            "SELECT assessment, assessed_at, discovery_reason, source_revision FROM handovr_m1.discovery_completion WHERE project_id=$1 AND interview_id=$2",
            bind(active),
          )
        ).rows,
      ).toEqual([
        {
          assessment: null,
          assessed_at: null,
          discovery_reason: "caller_stop",
          source_revision: scenario === "missing state" ? 0 : 1,
        },
      ]);
      expect(
        (
          await pool.query(
            "SELECT interview_id, source_revision FROM handovr_m1.generation_jobs WHERE interview_id=ANY($1)",
            [[active.interviewId, separate.interviewId]],
          )
        ).rows,
      ).toEqual([
        {
          interview_id: active.interviewId,
          source_revision: scenario === "missing state" ? 0 : 1,
        },
      ]);
      expect(await voice.isLive(separate)).toBe(true);
    },
  );

  it.each(["assessed", "historical reason only"] as const)(
    "preserves an existing %s caller-stop handoff across concurrent and conflicting terminal replays",
    async (existing) => {
      const active = await session();
      await apply(await admit(active));
      const stop = await admit(active, 3, "Please stop the interview.");
      const fallback = {
        reason: "caller_stop",
        transportReason: "discovery",
        callerStopEventId: stop.idempotencyKey,
      } as const;
      const other = new VoiceStore(
        second,
        config.INVITATION_VERIFIER_SECRET,
        5,
        true,
      );
      const complete = (
        decision:
          | typeof fallback
          | { reason: "caller_stop"; transportReason: "discovery" },
      ) =>
        voice.end(
          active.callSid,
          "completed",
          "completed",
          active,
          undefined,
          undefined,
          decision,
        );
      const callback = () =>
        other.end(active.callSid, "interrupted", "interruption");
      let competing: Promise<boolean> | undefined;
      if (existing === "assessed") {
        const restore = setupFault(pool, (sql) => {
          if (sql.includes("UPDATE handovr_m1.calls SET closed = true"))
            competing = callback();
          if (sql === "COMMIT")
            throw new Error(
              "Synthetic loss of terminal commit acknowledgement",
            );
        });
        try {
          await expect(complete(fallback)).rejects.toBeInstanceOf(
            VoiceCommitUnconfirmed,
          );
          expect(competing).toBeDefined();
          expect(await competing).toBe(true);
        } finally {
          restore();
        }
      } else {
        expect(
          await complete({
            reason: "caller_stop",
            transportReason: "discovery",
          }),
        ).toBe(true);
      }

      const handoff = () =>
        pool
          .query(
            "SELECT d.*, j.id AS job, i.state->>'status' AS status FROM handovr_m1.discovery_completion d JOIN handovr_m1.generation_jobs j USING (project_id, interview_id) JOIN handovr_m1.interviews i ON i.project_id=d.project_id AND i.id=d.interview_id WHERE d.project_id=$1 AND d.interview_id=$2",
            bind(active),
          )
          .then(({ rows }) => rows);
      const before = await handoff();
      expect(before).toMatchObject([
        {
          assessment:
            existing === "assessed"
              ? expect.objectContaining({ disposition: "incomplete" })
              : null,
          discovery_reason: "caller_stop",
          source_revision: 1,
          termination_event: "discovery",
          status: "completed",
          job: expect.any(String),
        },
      ]);
      const conflicting = {
        disposition: "sufficient" as const,
        coverageScore: 100,
        unresolvedCriticalGapIds: [],
        unresolvedContradictionIds: [],
        exhaustedObjectiveKeys: [],
      };
      const replay = (sourceRevision: number) =>
        other.end(
          active.callSid,
          "completed",
          "completed",
          active,
          undefined,
          undefined,
          {
            ...fallback,
            sourceRevision,
            completion: conflicting,
          },
        );
      expect(
        await Promise.all([
          complete(fallback),
          replay(1),
          replay(0),
          callback(),
          callback(),
        ]),
      ).toEqual([true, true, true, true, true]);
      expect(await handoff()).toEqual(before);
    },
  );

  async function verifyCallerStop(
    reservation:
      | "ordinary"
      | "never"
      | "late"
      | "failure"
      | "settlement failure"
      | "withdrawal",
  ) {
    const { invitation, call, step } = await invite();
    const model = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>(
      async ({ data }) => ({
        ok: true,
        value: proposal(data.currentTurn.id),
        usage: { inputTokens: 20, outputTokens: 10 },
      }),
    );
    const app = await buildApp(
      {
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        voice: {
          ...config,
          DATABASE_URL: databaseUrl,
          VOICE_DISCOVERY_MODE: "durable",
        },
      },
      undefined,
      undefined,
      { modelId: "scripted-m3", analyzeTurn: model },
    );
    let releaseReservation!: () => void;
    const reservationGate = new Promise<void>((resolve) => {
      releaseReservation = resolve;
    });
    let notifyReservationStarted!: () => void;
    const reservationEntered = new Promise<void>((resolve) => {
      notifyReservationStarted = resolve;
    });
    const originalReserve = PostgresDiscoveryRepository.prototype.reserve;
    let stopSignal: AbortSignal | undefined;
    let lateResult: ReturnType<typeof originalReserve> | undefined;
    const reserve =
      reservation === "ordinary" || reservation === "settlement failure"
        ? undefined
        : vi
            .spyOn(PostgresDiscoveryRepository.prototype, "reserve")
            .mockImplementation(async function (
              this: PostgresDiscoveryRepository,
              ...args
            ) {
              if (
                args[0].interviewId !== invitation.interviewId ||
                model.mock.calls.length !== 2
              )
                return originalReserve.apply(this, args);
              stopSignal = args[1];
              notifyReservationStarted();
              if (reservation === "failure")
                throw new Error("Synthetic caller-stop reservation failure");
              await reservationGate;
              lateResult = originalReserve.apply(this, args);
              return lateResult;
            });
    const originalSettle = PostgresDiscoveryRepository.prototype.settle;
    const settle =
      reservation === "settlement failure"
        ? vi
            .spyOn(PostgresDiscoveryRepository.prototype, "settle")
            .mockImplementation(async function (
              this: PostgresDiscoveryRepository,
              ...args
            ) {
              const [input, outcome, abort] = args;
              if (
                input.interviewId !== invitation.interviewId ||
                outcome.kind !== "close" ||
                outcome.reason !== "caller_stop"
              )
                return originalSettle.apply(this, args);
              stopSignal = abort;
              return { ok: false, code: "persistence_failure" };
            })
        : undefined;
    let socket: WebSocket | undefined;
    try {
      await app.listen({ host: "127.0.0.1", port: 0 });
      const { port } = app.server.address() as AddressInfo;
      socket = new WebSocket("ws://127.0.0.1:" + port + "/api/voice/stream", {
        headers: {
          "x-twilio-signature": signature(canonicalStreamUrl(origin)),
        },
      });
      const ws = socket;
      const messages = on(ws, "message", { close: ["close"] });
      const next = async () => {
        const message = await messages.next();
        if (message.done) throw new Error("Relay closed before the next frame");
        return JSON.parse(String(message.value[0])) as unknown;
      };
      const prompt = (voicePrompt: string) =>
        ws.send(
          JSON.stringify({
            type: "prompt",
            voicePrompt,
            last: true,
            lang: "en-US",
          }),
        );
      await once(ws, "open");
      const intro = next();
      ws.send(JSON.stringify(setup(call, sid("VX"), step)));
      expect(await intro).toMatchObject({ type: "text" });
      const question = next();
      prompt(statement);
      expect(await question).toMatchObject({
        type: "text",
        token: expect.stringMatching(/^Does this rule apply as stated/),
      });
      const clarification = next();
      prompt("Yes.");
      expect(await clarification).toMatchObject({ type: "text" });
      expect(
        (
          await pool.query(
            "SELECT id FROM handovr_m1.claims WHERE project_id=$1",
            [invitation.projectId],
          )
        ).rowCount,
      ).toBe(1);
      const scope = [invitation.projectId, invitation.interviewId];
      const readCompletion = async () =>
        (
          await pool.query(
            "SELECT assessment, discovery_reason, source_revision, assessed_at, termination_event FROM handovr_m1.discovery_completion WHERE project_id=$1 AND interview_id=$2",
            scope,
          )
        ).rows;
      prompt("Please stop the interview.");
      if (reservation === "withdrawal") {
        await reservationEntered;
        ws.send(JSON.stringify({ type: "dtmf", digit: "9" }));
        expect(await next()).toMatchObject({
          type: "end",
          handoffData: JSON.stringify({ reasonCode: "withdraw" }),
        });
        expect(stopSignal?.aborted).toBe(true);
        expect(model).toHaveBeenCalledTimes(2);
        expect(await readCompletion()).toEqual([
          {
            assessment: null,
            assessed_at: null,
            discovery_reason: null,
            source_revision: 2,
            termination_event: "withdraw",
          },
        ]);
        expect(
          (
            await pool.query(
              "SELECT state->>'status' AS status, state->>'consentStatus' AS consent FROM handovr_m1.interviews WHERE project_id=$1 AND id=$2",
              scope,
            )
          ).rows,
        ).toEqual([{ status: "cancelled", consent: "withdrawn" }]);
        expect(
          (
            await pool.query(
              "SELECT id FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2",
              scope,
            )
          ).rowCount,
        ).toBe(0);
        return;
      }
      if (reservation !== "settlement failure")
        expect(await next()).toMatchObject({
          type: "text",
          token: "Understood. Thank you for your time.",
        });
      expect(await next()).toMatchObject({
        type: "end",
        handoffData: JSON.stringify({ reasonCode: "discovery" }),
      });
      expect(model).toHaveBeenCalledTimes(2);
      if (reservation !== "ordinary") expect(stopSignal?.aborted).toBe(true);
      if (reservation === "never" || reservation === "late")
        expect(stopSignal?.reason).toMatchObject({ name: "TimeoutError" });
      if (reservation === "late") {
        releaseReservation();
        await Promise.resolve();
        expect(lateResult).toBeDefined();
        expect(await lateResult).toEqual({ ok: false, code: "lease_lost" });
      }
      const originalCompletion = await readCompletion();
      const knowledge = await readKnowledge(pool, invitation);
      expect(knowledge.discovery?.revision).toBe(2);
      expect(knowledge.gaps).toHaveLength(1);
      const assessment = {
        disposition: "incomplete",
        coverageScore: knowledge.discovery!.coverageScore,
        unresolvedCriticalGapIds: [knowledge.gaps[0]!.id],
        unresolvedContradictionIds: [],
        exhaustedObjectiveKeys: [],
      };
      expect(originalCompletion).toEqual([
        {
          discovery_reason: "caller_stop",
          source_revision: 2,
          termination_event: "discovery",
          assessed_at: expect.any(Date),
          assessment,
        },
      ]);
      expect(
        (
          await pool.query(
            "SELECT body FROM handovr_m1.turns WHERE project_id=$1 AND interview_id=$2 AND role='user' ORDER BY sequence",
            scope,
          )
        ).rows,
      ).toEqual(
        [statement, "Yes.", "Please stop the interview."].map((body) => ({
          body,
        })),
      );
      expect(
        (
          await pool.query(
            "SELECT payload->>'statement' AS statement FROM handovr_m1.claims WHERE project_id=$1 AND interview_id=$2",
            scope,
          )
        ).rows,
      ).toEqual([{ statement }]);
      const selected = await pool.query(
        "SELECT metadata FROM handovr_m1.discovery_events WHERE project_id=$1 AND stage='question_selected' ORDER BY recorded_at LIMIT 1",
        [invitation.projectId],
      );
      expect(selected.rows).toMatchObject([
        {
          metadata: {
            intent: "confirm",
            attempt: 1,
            targetCategory: "claim",
          },
        },
      ]);
      expect(
        model.mock.calls[1]?.[0].data.currentTurn.precedingQuestion?.delivery,
      ).toBe("pending");
      expect(
        (
          await pool.query(
            "SELECT delivery FROM handovr_m1.question_answers WHERE project_id=$1",
            [invitation.projectId],
          )
        ).rows,
      ).toEqual(Array.from({ length: 3 }, () => ({ delivery: "pending" })));
      expect(
        (
          await pool.query(
            "SELECT outcome, input_tokens FROM handovr_m1.discovery_usage WHERE project_id=$1",
            [invitation.projectId],
          )
        ).rows,
      ).toEqual(
        Array.from({ length: 2 }, () => ({
          outcome: "ok",
          input_tokens: 20,
        })),
      );
      expect(
        (
          await app.inject(
            signedForm("/api/voice/status", {
              AccountSid: config.TWILIO_ACCOUNT_SID,
              CallSid: call,
              CallStatus: "completed",
              CallDuration: "10",
            }),
          )
        ).statusCode,
      ).toBe(204);
      expect(
        (
          await second.query(
            "SELECT status, source_revision, source_review_revision FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2",
            scope,
          )
        ).rows,
      ).toEqual([
        { status: "pending", source_revision: 2, source_review_revision: 0 },
      ]);
      expect(await readCompletion()).toEqual(originalCompletion);
      const jobId = await readyJob(invitation);
      const generation = new PostgresGenerationJobs(pool, invitation);
      const request = lease(jobId);
      value(await generation.claim(request));
      expect(
        value(await generation.loadInput(jobId, request.leaseToken)),
      ).toMatchObject({
        historicalCompletion: assessment,
        discoveryReason: "caller_stop",
        sourceRevision: 2,
        sourceReviewRevision: 0,
      });
    } finally {
      if (reservation === "withdrawal") releaseReservation();
      settle?.mockRestore();
      reserve?.mockRestore();
      socket?.terminate();
      await app.close();
    }
  }

  it.each([
    "ordinary",
    "never",
    "late",
    "failure",
    "settlement failure",
    "withdrawal",
  ] as const)(
    "runs scripted M2 over a signed local WebSocket through canonical answers and one generation handoff (%s)",
    verifyCallerStop,
    15000,
  );
});
