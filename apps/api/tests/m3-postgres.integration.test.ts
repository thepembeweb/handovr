import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { Pool, type PoolClient, type QueryResult } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { artifactSchema, type AnalyzeTurnResult } from "@handovr/contracts";
import {
  businessProcessDiscoveryProfile,
  prepareValidatedTurnChanges,
  type OperationResult,
} from "@handovr/discovery";
import type {
  DiscoveryAnalysisModel,
  DiscoveryQuestion,
  DiscoveryTurnRequest,
} from "@handovr/discovery/runtime";
import { buildApp } from "../src/app.js";
import { createDurableVoiceDiscovery } from "../src/discovery/durable-runtime.js";
import { PostgresGenerationJobs } from "../src/discovery/generation-jobs.js";
import { PostgresDiscoveryRepository } from "../src/discovery/postgres-adapter.js";
import { readQuestionControl } from "../src/discovery/questions.js";
import {
  PostgresParticipants,
  PostgresProjects,
  readKnowledge,
} from "../src/discovery/records.js";
import { deleteProject } from "../src/discovery/retention.js";
import {
  PostgresArtifacts,
  PostgresClaimReview,
} from "../src/discovery/review.js";
import { acceptEvidence } from "../src/voice/evidence.js";
import { migrateDatabase, migrateVoice } from "../src/voice/operators.js";
import { openVoicePool } from "../src/voice/postgres.js";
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
const bind = ({ projectId, interviewId }: Session) => [projectId, interviewId];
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

  async function readyJob(active: Session) {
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
    ).toEqual([1, 2, 3, 4].map((version) => ({ version })));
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
      ).toEqual([{ version: 4 }]);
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
    const first = new PostgresGenerationJobs(pool, active);
    const other = new PostgresGenerationJobs(second, active);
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
    const worker = new PostgresGenerationJobs(pool, active);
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
    const worker = new PostgresGenerationJobs(second, active);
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
      await worker.complete(finish, [
        {
          ...artifact,
          claimDependencies: [{ claimId: claim.id, claimRevision: 3 }],
        },
      ]),
    ).toEqual({ ok: false, code: "invalid_state" });
    expect(
      value(
        await measure("job completion", () =>
          worker.complete(finish, [artifact]),
        ),
      ).status,
    ).toBe("succeeded");
    expect(
      value(
        await measure("job completion", () =>
          worker.complete(finish, [artifact]),
        ),
      ).status,
    ).toBe("succeeded");
    expect(
      await worker.complete(finish, [{ ...artifact, version: 2 }]),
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

  it("runs scripted M2 over a signed local WebSocket through canonical answers and one generation handoff", async () => {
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
      const next = async () =>
        JSON.parse(String((await once(ws, "message"))[0])) as unknown;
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
      const closing = next();
      prompt("Please stop the interview.");
      expect(await closing).toMatchObject({
        type: "text",
        token: "Understood. Thank you for your time.",
      });
      expect(await next()).toMatchObject({ type: "end" });
      expect(model).toHaveBeenCalledTimes(2);
      expect(
        model.mock.calls[1]?.[0].data.currentTurn.precedingQuestion?.delivery,
      ).toBe("pending");
      expect(
        (
          await pool.query(
            "SELECT assessment, discovery_reason FROM handovr_m1.discovery_completion WHERE project_id=$1",
            [invitation.projectId],
          )
        ).rows,
      ).toMatchObject([
        {
          discovery_reason: "caller_stop",
          assessment: { disposition: "incomplete" },
        },
      ]);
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
        Array.from({ length: 2 }, () => ({ outcome: "ok", input_tokens: 20 })),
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
            "SELECT id FROM handovr_m1.generation_jobs WHERE project_id=$1",
            [invitation.projectId],
          )
        ).rowCount,
      ).toBe(1);
    } finally {
      socket?.terminate();
      await app.close();
    }
  }, 15000);
});
