import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import Fastify from "fastify";
import { setTimeout as delay } from "node:timers/promises";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { buildApp } from "../src/app.js";
import { interviewSchema, type AnalyzeTurnResult } from "@handovr/contracts";
import {
  createDiscoveryExecutor,
  type AnalysisContext,
  type DiscoveryAnalysisModel,
} from "@handovr/discovery/runtime";
import { SimulatedDiscoveryRepository } from "@handovr/discovery/simulation";
import {
  createVoiceDiscoveryHandler,
  type CompletedTurnDiscovery,
} from "../src/discovery/voice-adapter.js";
import {
  claimDemoJob,
  completeDemoJob,
  enqueueDemoJob,
  dispatchPath,
  protectDispatch,
  addDispatchRoute,
} from "../src/voice/jobs.js";
import type { ModelResult, VoiceModel } from "../src/voice/model.js";
import { migrateVoice } from "../src/voice/operators.js";
import {
  openVoicePool,
  transaction,
  VoiceCommitUnconfirmed,
} from "../src/voice/postgres.js";
import * as deadlines from "../src/voice/deadline.js";
import { acceptEvidence } from "../src/voice/evidence.js";
import {
  canonicalStreamUrl,
  normalizeRelayEvent,
} from "../src/voice/protocol.js";
import { streamPath } from "../src/voice/settings.js";
import { VoiceStore, UnconfirmedSetup } from "../src/voice/store.js";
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
const goodResponse: ModelResult = {
  ok: true,
  speech: "Who is responsible for that check?",
  inputTokens: 55,
  outputTokens: 12,
  estimatedMicroUsd: 41.2,
};
const defaultDuration = 900;
const maxDuration = 1800;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

run("M1 real PostgreSQL and local WebSocket integration", () => {
  let pool: ReturnType<typeof openVoicePool>;
  let repository: VoiceStore;
  let otherInstance: VoiceStore;

  beforeAll(async () => {
    const target = new URL(url!);
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
      !/^\/handovr_m1(?:_\w+)?$/.test(target.pathname)
    ) {
      throw new Error("Supply a dedicated local handovr_m1 test database");
    }
    pool = openVoicePool(url!);
    await migrateVoice(pool);
    await migrateVoice(pool);
    repository = new VoiceStore(pool, config.INVITATION_VERIFIER_SECRET, 5);
    // A separate pool acts as a second function instance.
    const otherPool = openVoicePool(url!);
    otherInstance = new VoiceStore(
      otherPool,
      config.INVITATION_VERIFIER_SECRET,
      5,
    );
    return async () => otherPool.end();
  });

  afterAll(async () => {
    await pool?.end();
  });

  async function inviteAndAdmit(
    store = repository,
    requested = defaultDuration,
  ) {
    const invite = await store.createSyntheticInterview(
      1800,
      requested,
      maxDuration,
    );
    const call = sid();
    const initial = await store.inbound(call);
    if (initial.kind !== "initial")
      throw new Error("Initial call did not reach Gather");
    const admission = await store.admit(call, initial.step, invite.code);
    if (admission.kind !== "consent")
      throw new Error("Synthetic call was not admitted");
    return { invite, call, admission, initial };
  }

  async function state(call: string) {
    const result = await pool.query<{
      revision: number;
      state: {
        status: string;
        consentStatus: string;
        consentRecord?: unknown;
        terminationReason?: string;
      };
    }>(
      "SELECT revision, state FROM handovr_m1.interviews WHERE call_sid = $1",
      [call],
    );
    return result.rows[0];
  }

  it("applies timeout settings only within a PostgreSQL transaction", async () => {
    const read =
      "SELECT current_setting('statement_timeout') AS statement, current_setting('lock_timeout') AS lock";
    const baseline = (await pool.query(read)).rows;
    const scoped = await transaction(pool, (client) => client.query(read));
    expect(scoped.rows).toEqual([{ statement: "3s", lock: "1500ms" }]);
    expect((await pool.query(read)).rows).toEqual(baseline);
  });

  it("applies the migration and enforces scoped participant references", async () => {
    const invite = await repository.createSyntheticInterview(
      1800,
      defaultDuration,
      maxDuration,
    );
    expect(
      await pool.query(
        "SELECT version FROM handovr_m1.migrations ORDER BY version",
      ),
    ).toMatchObject({ rows: [{ version: 1 }, { version: 2 }] });
    await expect(
      pool.query(
        "UPDATE handovr_m1.interviews SET participant_id = 'participant:unrelated', state = jsonb_set(state, '{participantId}', to_jsonb('participant:unrelated'::text)) WHERE id = $1",
        [invite.interviewId],
      ),
    ).rejects.toMatchObject({ code: "23503" });
    const row = await pool.query<{ selector: Buffer; verifier: Buffer }>(
      "SELECT selector, verifier FROM handovr_m1.interviews WHERE id = $1",
      [invite.interviewId],
    );
    expect(row.rows[0]?.selector.length).toBe(32);
    expect(row.rows[0]?.verifier.length).toBe(32);
  });

  it("upgrades original M1 SQL and legacy consent without changing stored state", async () => {
    const name = "handovr_m1_legacy_" + randomUUID().replaceAll("-", "");
    // The enclosing suite only permits a disposable localhost test database.
    await pool.query("CREATE DATABASE " + name);
    const target = new URL(url!);
    target.pathname = "/" + name;
    const original = openVoicePool(target.toString());
    try {
      const initial = await readFile(
        new URL("../migrations/001_voice.sql", import.meta.url),
        "utf8",
      );
      await original.query(initial);
      const { call, admission, invite } = await inviteAndAdmit();
      await repository.consent(call, admission.step, true);
      const {
        rows: [data],
      } = await pool.query<{
        participant_id: string;
        invitation_id: string;
        selector: Buffer;
        verifier: Buffer;
        expires_at: Date;
        state: unknown;
        revision: number;
      }>("SELECT * FROM handovr_m1.interviews WHERE call_sid = $1", [call]);
      if (!data) throw new Error("Legacy fixture missing");
      await transaction(original, async (client) => {
        await client.query(
          "INSERT INTO handovr_m1.projects VALUES ($1, 'Legacy synthetic project')",
          [invite.projectId],
        );
        await client.query(
          "INSERT INTO handovr_m1.participants VALUES ($1, $2)",
          [invite.projectId, data.participant_id],
        );
        await client.query(
          "INSERT INTO handovr_m1.calls (sid, trace_id, step) VALUES ($1,$2,$3)",
          [call, randomUUID(), admission.step],
        );
        await client.query(
          "INSERT INTO handovr_m1.interviews (project_id,id,participant_id,invitation_id,selector,verifier,expires_at,call_sid,revision,state) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
          [
            invite.projectId,
            invite.interviewId,
            data.participant_id,
            data.invitation_id,
            data.selector,
            data.verifier,
            data.expires_at,
            call,
            data.revision,
            data.state,
          ],
        );
      });
      await Promise.all([migrateVoice(original), migrateVoice(original)]);
      expect(
        (
          await original.query(
            "SELECT version FROM handovr_m1.migrations ORDER BY version",
          )
        ).rows,
      ).toEqual([{ version: 1 }, { version: 2 }]);
      const legacy = new VoiceStore(
        original,
        config.INVITATION_VERIFIER_SECRET,
        5,
      );
      expect(await legacy.consent(call, admission.step, true)).toEqual({
        kind: "ended",
      });
      expect(
        (
          await original.query(
            "SELECT state, revision, consent_step, withdrawn_at FROM handovr_m1.interviews",
          )
        ).rows,
      ).toEqual([
        {
          state: data.state,
          revision: data.revision,
          consent_step: null,
          withdrawn_at: null,
        },
      ]);
    } finally {
      await original.end();
    }
  });

  it("atomically admits only one concurrent call and accepts a duplicate callback on the winner without updating revision", async () => {
    const { code } = await repository.createSyntheticInterview(
      1800,
      defaultDuration,
      maxDuration,
    );
    const calls = [sid(), sid()] as const;
    const initial = await Promise.all(
      calls.map((call) => repository.inbound(call)),
    );
    const results = await Promise.all(
      calls.map((call, index) => {
        const step = initial[index];
        if (step?.kind !== "initial") throw new Error("Missing challenge");
        return (index ? repository : otherInstance).admit(
          call,
          step.step,
          code,
        );
      }),
    );
    const winner = results.findIndex((value) => value.kind === "consent");
    expect(results.map((value) => value.kind).sort()).toEqual([
      "consent",
      "retry",
    ]);
    const call = calls[winner]!;
    const version = (await state(call))?.revision;
    const initialStep = initial[winner];
    if (initialStep?.kind !== "initial")
      throw new Error("Missing winner challenge");
    expect(await otherInstance.admit(call, initialStep.step, code)).toEqual(
      results[winner],
    );
    expect((await state(call))?.revision).toBe(version);
  });

  it("counts distinct failed admission attempts, deduplicates retries and locks the associated invitation", async () => {
    const { code } = await repository.createSyntheticInterview(
      1800,
      defaultDuration,
      maxDuration,
    );
    const wrongCode = code.slice(0, -1) + (code.endsWith("0") ? "1" : "0");
    const call = sid();
    const initial = await repository.inbound(call);
    if (initial.kind !== "initial")
      throw new Error("Missing initial challenge");
    let step = initial.step;
    for (let attempt = 1; attempt <= 5; attempt++) {
      const result = await repository.admit(call, step, wrongCode);
      expect(await otherInstance.admit(call, step, wrongCode)).toEqual(result);
      const {
        rows: [row],
      } = await pool.query(
        "SELECT attempts FROM handovr_m1.calls WHERE sid = $1",
        [call],
      );
      expect(row?.attempts).toBe(attempt);
      if (result.kind === "retry") step = result.step;
      else expect(result.kind).toBe("denied");
    }
    const freshCall = sid();
    const fresh = await repository.inbound(freshCall);
    if (fresh.kind !== "initial")
      throw new Error("Missing second call challenge");
    expect((await repository.admit(freshCall, fresh.step, code)).kind).toBe(
      "retry",
    );
  });

  it("rejects an expired invitation", async () => {
    const invite = await repository.createSyntheticInterview(
      1800,
      defaultDuration,
      maxDuration,
    );
    await pool.query(
      "UPDATE handovr_m1.interviews SET expires_at = clock_timestamp() WHERE id = $1",
      [invite.interviewId],
    );
    const call = sid();
    const initial = await repository.inbound(call);
    if (initial.kind !== "initial")
      throw new Error("Missing initial challenge");
    expect((await repository.admit(call, initial.step, invite.code)).kind).toBe(
      "retry",
    );
    expect(await state(call)).toBeUndefined();
  });

  it("requires consent, rejects cross-interview and malformed canonical consent and fences concurrent decisions", async () => {
    const { call, admission, invite } = await inviteAndAdmit();
    const other = await inviteAndAdmit();
    expect(await repository.consent(call, other.admission.step, true)).toEqual({
      kind: "ended",
    });
    expect(
      await repository.start(call, sid("VX"), admission.step, () => 50),
    ).toBeUndefined();
    const first = await repository.consent(call, admission.step, true);
    const revision = (await state(call))?.revision;
    expect(first).toEqual({ kind: "connect", step: admission.step });
    expect(await otherInstance.consent(call, admission.step, true)).toEqual(
      first,
    );
    expect((await state(call))?.revision).toBe(revision);
    await pool.query(
      `
      UPDATE handovr_m1.interviews
      SET state = jsonb_set(state, '{consentRecord,interviewId}', to_jsonb('interview:out-of-scope'::text))
      WHERE id = $1
    `,
      [invite.interviewId],
    );
    await expect(
      repository.start(call, sid("VX"), admission.step, () => 50),
    ).rejects.toThrow();
  });

  it("records authenticated withdrawal after an ordinary terminal callback", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const session = await repository.start(
      call,
      sid("VX"),
      admission.step,
      () => 50,
    );
    if (!session) throw new Error("Missing session");
    await otherInstance.end(call, "completed", "completed");
    expect(await repository.withdrawConsent(session, 3)).toBe(true);
    expect((await state(call))?.state).toMatchObject({
      status: "completed",
      terminationReason: "completed",
      consentStatus: "withdrawn",
    });
  });

  it("keeps declined consent terminal without a consent record or connection", async () => {
    const { call, admission } = await inviteAndAdmit();
    expect(await repository.consent(call, admission.step, false)).toEqual({
      kind: "ended",
    });
    expect(
      await repository.start(call, sid("VX"), admission.step, () => 50),
    ).toBeUndefined();
    expect((await state(call))?.state).toMatchObject({
      status: "cancelled",
      consentStatus: "declined",
      terminationReason: "consent_declined",
    });
    expect((await state(call))?.state.consentRecord).toBeUndefined();
  });

  it("fences session ownership, preserves one idempotent eligible turn, and rejects late writes", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const connected = await Promise.all([
      repository.start(call, sid("VX"), admission.step, () => 50),
      otherInstance.start(call, sid("VX"), admission.step, () => 50),
    ]);
    const session = connected.find((value) => value !== undefined);
    expect(connected.filter(Boolean)).toHaveLength(1);
    if (!session) throw new Error("Missing session");
    expect(
      await repository.persistTurn(
        session,
        "voice:early",
        "user",
        "Pre-consent synthetic input",
        "2020-01-01T00:00:00.000Z",
      ),
    ).toBe(false);
    expect(
      await repository.persistTurn(
        { ...session, revision: 0 },
        "voice:stale",
        "user",
        "Stale",
        new Date().toISOString(),
      ),
    ).toBeUndefined();
    expect(
      await repository.persistTurn(
        { ...session, projectId: "project:other" },
        "voice:scope",
        "user",
        "Other project",
        new Date().toISOString(),
      ),
    ).toBeUndefined();
    const at = new Date().toISOString();
    const written = await Promise.all(
      [repository, otherInstance].map((store) =>
        store.persistTurn(
          session,
          "voice:fixture_1",
          "user",
          "Synthetic evidence",
          at,
        ),
      ),
    );
    expect(written.sort()).toEqual([false, true]);
    expect(await otherInstance.withdrawConsent(session, 4)).toBe(true);
    expect(await repository.isLive(session)).toBe(false);
    expect(
      await repository.persistTurn(
        session,
        "voice:fixture_2",
        "user",
        "Late",
        at,
      ),
    ).toBeUndefined();
    expect((await state(call))?.state).toMatchObject({
      status: "cancelled",
      consentStatus: "withdrawn",
    });
  });

  it("claims a job once, reclaims the expired lease, and fences stale completion", async () => {
    const id = await enqueueDemoJob(pool);
    const claimed = await Promise.all([claimDemoJob(pool), claimDemoJob(pool)]);
    expect(claimed.filter(Boolean)).toHaveLength(1);
    const job = claimed.find((value) => value !== undefined);
    expect(job?.id).toBe(id);
    if (!job) throw new Error("Missing leased job");
    await pool.query(
      "UPDATE handovr_m1.jobs SET lease_until = clock_timestamp() WHERE id = $1",
      [id],
    );
    const retried = await claimDemoJob(pool);
    expect(retried).toMatchObject({ id });
    if (!retried) throw new Error("Missing recovered job");
    expect(await completeDemoJob(pool, job)).toBe(false);
    expect(await completeDemoJob(pool, retried)).toBe(true);
    expect(await completeDemoJob(pool, retried)).toBe(false);
  });

  async function application(
    model: VoiceModel,
    cap = 30,
    modelTimeout = config.OPENAI_TIMEOUT_MS,
    discovery?: CompletedTurnDiscovery,
    maxModelRequests?: number,
    silenceSeconds = config.VOICE_SILENCE_SECONDS,
  ) {
    const app = await buildApp(
      {
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        voice: {
          ...config,
          DATABASE_URL: url!,
          DEPLOYMENT_SESSION_MAX_SECONDS: cap,
          VOICE_SILENCE_SECONDS: silenceSeconds,
          VOICE_ELIGIBILITY_CHECK_MS: 100,
          OPENAI_TIMEOUT_MS: modelTimeout,
          ...(maxModelRequests === undefined
            ? {}
            : { VOICE_MAX_MODEL_REQUESTS: maxModelRequests }),
        },
      },
      model,
      discovery,
    );
    const address = await app.listen({ port: 0, host: "127.0.0.1" });
    const ws = address.replace("http://", "ws://") + streamPath;
    return { app, ws };
  }

  async function connect(ws: string) {
    const client = new WebSocket(ws, {
      headers: { "x-twilio-signature": signature(canonicalStreamUrl(origin)) },
    });
    await once(client, "open");
    return client;
  }

  async function nextFrame(client: WebSocket) {
    const [buffer] = await once(client, "message");
    return JSON.parse(String(buffer)) as unknown;
  }

  function speak(client: WebSocket, voicePrompt: string, last = true) {
    client.send(
      JSON.stringify({ type: "prompt", lang: "en-US", last, voicePrompt }),
    );
  }

  async function verifiedSetup(ws: string, call: string, step: string) {
    const client = await connect(ws);
    const greeting = nextFrame(client);
    client.send(JSON.stringify(setup(call, sid("VX"), step)));
    expect(await greeting).toMatchObject({
      type: "text",
      token: expect.stringContaining("Handovr"),
    });
    return client;
  }

  async function sendTerminal(app: FastifyInstance, call: string) {
    const identity = {
      AccountSid: config.TWILIO_ACCOUNT_SID,
      CallSid: call,
      CallStatus: "completed",
      CallDuration: "34",
    };
    return app.inject(signedForm("/api/voice/status", identity));
  }

  it("rejects an unsigned upgrade and signed setups without admission or consent", async () => {
    const model = vi.fn<VoiceModel>();
    const { app, ws } = await application(model);
    try {
      const unsigned = new WebSocket(ws);
      await expect(once(unsigned, "open")).rejects.toThrow("403");
      const { call, admission } = await inviteAndAdmit();
      for (const candidate of [sid(), call]) {
        const socket = await connect(ws);
        const closed = once(socket, "close");
        socket.send(
          JSON.stringify(setup(candidate, sid("VX"), admission.step)),
        );
        speak(socket, "Pre-consent content");
        expect(await closed).toEqual([1008, expect.anything()]);
      }
      expect(model).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("saves the final turn first, invalidates late output, and durably withdraws with DTMF", async () => {
    const { call, admission, invite } = await inviteAndAdmit();
    await otherInstance.consent(call, admission.step, true);
    let oldGeneration: AbortSignal | undefined;
    let release: (() => void) | undefined;
    const model = vi.fn<VoiceModel>(async (history, abort) => {
      const result = await pool.query<{ body: string }>(
        "SELECT body FROM handovr_m1.turns WHERE interview_id = $1 AND role = 'user'",
        [invite.interviewId],
      );
      expect(result.rows.map((row) => row.body)).toContain(history.at(-1));
      if (history.length === 1) {
        oldGeneration = abort;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return { ...goodResponse, speech: "Superseded output" };
      }
      return goodResponse;
    });
    const { app, ws } = await application(model);
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      speak(socket, "Discard this partial", false);
      expect(model).not.toHaveBeenCalled();
      speak(socket, "We verify the supplier's records.");
      await vi.waitFor(() => expect(release).toBeDefined());
      socket.send(
        JSON.stringify({
          type: "interrupt",
          durationUntilInterruptMs: 123,
          utteranceUntilInterrupt: "I’m Handovr",
        }),
      );
      await vi.waitFor(() => expect(oldGeneration?.aborted).toBe(true));
      const next = nextFrame(socket);
      speak(socket, "Finance checks the bank details.");
      release?.();
      expect(await next).toMatchObject({
        type: "text",
        token: goodResponse.speech,
      });
      const final = nextFrame(socket);
      socket.send(JSON.stringify({ type: "dtmf", digit: "9" }));
      expect(await final).toMatchObject({ type: "end" });
      expect((await state(call))?.state).toMatchObject({
        consentStatus: "withdrawn",
        status: "cancelled",
      });
      const rows = await pool.query<{
        body: string;
        delivery: string | null;
        interrupted_at: Date | null;
      }>(
        "SELECT body, delivery, interrupted_at FROM handovr_m1.turns WHERE interview_id = $1 ORDER BY sequence",
        [invite.interviewId],
      );
      expect(rows.rows).toHaveLength(4);
      expect(rows.rows.map((row) => row.delivery)).toEqual([
        "pending",
        null,
        null,
        "pending",
      ]);
      expect(rows.rows[0]?.interrupted_at).toBeInstanceOf(Date);
      expect(rows.rows.map((row) => row.body)).not.toContain(
        "Superseded output",
      );
      expect((await sendTerminal(app, call)).statusCode).toBe(204);
      expect((await state(call))?.state.consentStatus).toBe("withdrawn");
    } finally {
      release?.();
      await app.close();
    }
  });

  it.each([false, true])(
    "closes at the configured silence interval with prior meaningful response %s",
    async (responded) => {
      const { call, admission, invite } = await inviteAndAdmit();
      await repository.consent(call, admission.step, true);
      const model = vi.fn<VoiceModel>().mockResolvedValue(goodResponse);
      const silenceSeconds = 1;
      const { app, ws } = await application(
        model,
        30,
        config.OPENAI_TIMEOUT_MS,
        undefined,
        undefined,
        silenceSeconds,
      );
      let socket: WebSocket | undefined;
      const evidence = "Finance verifies supplier records.";
      try {
        let started = performance.now();
        socket = await verifiedSetup(ws, call, admission.step);
        speak(socket, "This partial is not evidence.", false);
        if (responded) {
          const reply = nextFrame(socket);
          started = performance.now();
          speak(socket, evidence);
          expect(await reply).toMatchObject({
            type: "text",
            token: goodResponse.speech,
          });
        }
        expect(await nextFrame(socket)).toMatchObject({
          type: "end",
          handoffData: JSON.stringify({ reasonCode: "silence" }),
        });
        expect(performance.now() - started).toBeGreaterThanOrEqual(
          silenceSeconds * 1000 - 10,
        );
        speak(socket, "This final prompt arrived after closure.");
        const settled = await state(call);
        expect(settled?.state).toMatchObject({
          status: "completed",
          terminationReason: "completed",
          consentStatus: "granted",
        });
        expect((await sendTerminal(app, call)).statusCode).toBe(204);
        expect((await state(call))?.revision).toBe(settled?.revision);
        expect(
          (
            await pool.query(
              "SELECT body FROM handovr_m1.turns WHERE interview_id=$1 AND role='user'",
              [invite.interviewId],
            )
          ).rows,
        ).toEqual(responded ? [{ body: evidence }] : []);
        expect(model).toHaveBeenCalledTimes(responded ? 1 : 0);
      } finally {
        socket?.terminate();
        await app.close();
      }
    },
  );

  function localDiscoveryFor(analyze: DiscoveryAnalysisModel["analyzeTurn"]) {
    const simulated = new SimulatedDiscoveryRepository();
    const execute = createDiscoveryExecutor({
      repository: simulated,
      model: { modelId: "scripted-relay", analyzeTurn: analyze },
      modelTimeoutMs: 1500,
    });
    const discovery = vi.fn(
      createVoiceDiscoveryHandler(execute, async (session, eventId, signal) => {
        const scope = {
          projectId: session.projectId,
          interviewId: session.interviewId,
        };
        const stored = (
          await pool.query<{
            turn_id: string;
            sequence: number;
            body: string;
            recorded_at: Date;
            state: Record<string, unknown>;
            participant_id: string;
            invitation_id: string;
            expires_at: Date;
            failed_attempts: number;
            invitation_locked: boolean;
            revision: number;
          }>(
            `
        SELECT t.turn_id, t.sequence, t.body, t.recorded_at, i.state, i.participant_id,
          i.invitation_id, i.expires_at, i.failed_attempts, i.invitation_locked, i.revision
        FROM handovr_m1.turns t JOIN handovr_m1.interviews i
          ON i.project_id = t.project_id AND i.id = t.interview_id AND i.session_sid = t.session_sid
        WHERE t.project_id = $1 AND t.interview_id = $2 AND t.session_sid = $3
          AND t.event_id = $4 AND t.role = 'user' AND i.call_sid = $5 AND i.revision = $6
      `,
            [
              scope.projectId,
              scope.interviewId,
              session.sessionSid,
              eventId,
              session.callSid,
              session.revision,
            ],
          )
        ).rows[0];
        if (signal.aborted || !stored) return;
        const interview = interviewSchema.parse({
          ...stored.state,
          revision: stored.revision,
          invitation: {
            id: stored.invitation_id,
            interviewId: scope.interviewId,
            participantId: stored.participant_id,
            expiresAt: stored.expires_at.toISOString(),
            failedAttempts: stored.failed_attempts,
            isLocked: stored.invitation_locked,
          },
        });
        if (!simulated.inspect(scope))
          simulated.addInterview(
            {
              project: {
                id: scope.projectId,
                name: "Synthetic voice discovery",
                objective: {
                  statement: "Document request approvals.",
                  successCriteria: [],
                },
                status: "active",
                discoveryProfileId: "business-process-v1",
                creatorId: "user:fixture",
                participants: [],
                revision: 0,
                createdAt: interview.createdAt,
                updatedAt: interview.updatedAt,
              },
              interview,
              discovery: {
                ...scope,
                profileId: "business-process-v1",
                profileVersion: "1",
                assessments: [],
                coverageScore: 0,
                revision: 0,
                updatedAt: interview.updatedAt,
              },
              turns: [],
              claims: [],
              gaps: [],
              contradictions: [],
            },
            session.liveUntil,
          );
        const admitted = simulated.admitTurn({
          ...scope,
          sessionId: session.sessionSid,
          expectedInterviewRevision: session.revision,
          idempotencyKey: eventId,
          turn: {
            ...scope,
            id: stored.turn_id,
            sequence: stored.sequence,
            role: "user",
            text: stored.body,
            timestamp: stored.recorded_at.toISOString(),
            finalTranscript: true,
            interrupted: false,
          },
        });
        return admitted.ok ? admitted.value.turnId : undefined;
      }),
    );
    return { discovery, simulated };
  }

  it("runs discovery only after PostgreSQL admits the completed Relay turn and suppresses interrupted or withdrawn analysis", async () => {
    const { call, admission, invite } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const interrupted = deferred<void>();
    const withdrawn = deferred<void>();
    const proposal = (context: AnalysisContext): AnalyzeTurnResult => ({
      newClaims: [
        {
          proposalRef: "proposal:voice",
          type: "process_step",
          sourceTurnIds: [context.data.currentTurn.id],
          confidence: 0.9,
          statement: context.data.currentTurn.text,
        },
      ],
      confirmedClaimIds: [],
      newGaps: [],
      resolvedGaps: [],
      potentialContradictions: [],
      coverageUpdates: [],
      proposedNextAction: "continue",
      spokenResponse: "Who approves the request?",
    });
    const analyze = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>(
      async (context) => {
        if (context.data.currentTurn.text.startsWith("Interrupted"))
          await interrupted.promise;
        if (context.data.currentTurn.text.startsWith("Withdrawn"))
          await withdrawn.promise;
        return { ok: true, value: proposal(context) };
      },
    );
    const { discovery, simulated } = localDiscoveryFor(analyze);
    const m1Model = vi.fn<VoiceModel>();
    const { app, ws } = await application(
      m1Model,
      30,
      config.OPENAI_TIMEOUT_MS,
      discovery,
    );
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      speak(socket, "Partial transcript", false);
      await socketBarrier(socket);
      expect(discovery).not.toHaveBeenCalled();
      speak(socket, "Interrupted answer.");
      await vi.waitFor(() => expect(analyze).toHaveBeenCalledTimes(1));
      socket.send(
        JSON.stringify({
          type: "interrupt",
          durationUntilInterruptMs: 123,
          utteranceUntilInterrupt: "I’m Handovr",
        }),
      );
      await vi.waitFor(() =>
        expect(analyze.mock.calls[0]?.[1].aborted).toBe(true),
      );
      interrupted.resolve();
      const next = nextFrame(socket);
      speak(socket, "Finance verifies the request.");
      expect(await next).toMatchObject({
        type: "text",
        token: "What happens next in the process?",
      });
      const scope = {
        projectId: invite.projectId,
        interviewId: invite.interviewId,
      };
      const captured = simulated.inspect(scope)?.claims;
      expect(captured).toMatchObject([
        { statement: "Finance verifies the request.", reviewStatus: "draft" },
      ]);
      const durable = await pool.query<{ turn_id: string; body: string }>(
        "SELECT turn_id, body FROM handovr_m1.turns WHERE interview_id = $1 AND role = 'user' ORDER BY sequence",
        [invite.interviewId],
      );
      expect(durable.rows.map((row) => row.body)).toEqual([
        "Interrupted answer.",
        "Finance verifies the request.",
      ]);
      expect(captured?.[0]?.sourceTurnIds).toEqual([durable.rows[1]?.turn_id]);

      speak(socket, "Withdrawn answer.");
      await vi.waitFor(() => expect(analyze).toHaveBeenCalledTimes(3));
      expect(
        analyze.mock.calls[2]?.[0].data.currentTurn.precedingQuestion,
      ).toMatchObject({
        role: "assistant",
        source: "context_only",
        intent: "explore_dimension",
        targetKey: "dimension:activities",
        text: "What happens next in the process?",
        delivery: "pending",
        interrupted: false,
      });
      const final = nextFrame(socket);
      socket.send(JSON.stringify({ type: "dtmf", digit: "9" }));
      expect(await final).toMatchObject({ type: "end" });
      expect(analyze.mock.calls[2]?.[1].aborted).toBe(true);
      withdrawn.resolve();
      expect((await state(call))?.state).toMatchObject({
        status: "cancelled",
        consentStatus: "withdrawn",
      });
      expect(simulated.inspect(scope)?.claims).toEqual(captured);
      expect(m1Model).not.toHaveBeenCalled();
    } finally {
      interrupted.resolve();
      withdrawn.resolve();
      await app.close();
    }
  });

  it("honors an admitted caller stop after the adaptive model budget is spent", async () => {
    const { call, admission, invite } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const analyze = vi
      .fn<DiscoveryAnalysisModel["analyzeTurn"]>()
      .mockResolvedValue({
        ok: false,
        category: "rate_limit",
      });
    const { discovery } = localDiscoveryFor(analyze);
    const { app, ws } = await application(
      vi.fn<VoiceModel>(),
      30,
      1000,
      discovery,
      1,
    );
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      const recovery = nextFrame(socket);
      speak(socket, "Finance verifies the request.");
      expect(await recovery).toMatchObject({
        type: "text",
        token: "Could you repeat the main point of your last answer?",
      });
      const frames: unknown[] = [];
      socket.on("message", (data) => frames.push(JSON.parse(String(data))));
      const closed = once(socket, "close");
      speak(
        socket,
        "Finance approves emergencies, but I'd like to end the interview now.",
      );
      await closed;
      expect(frames).toEqual([
        expect.objectContaining({
          type: "text",
          token: "Understood. Thank you for your time.",
        }),
        expect.objectContaining({ type: "end" }),
      ]);
      expect(analyze).toHaveBeenCalledTimes(1);
      expect(discovery).toHaveBeenCalledTimes(2);
      expect(discovery.mock.calls[1]?.[1].requestsRemaining).toBe(0);
      expect((await state(call))?.state).toMatchObject({
        status: "completed",
        consentStatus: "granted",
      });
      const { rows } = await pool.query<{
        body: string;
        delivery: string | null;
      }>(
        "SELECT body, delivery FROM handovr_m1.turns WHERE interview_id = $1 ORDER BY sequence",
        [invite.interviewId],
      );
      expect(rows.slice(-2)).toMatchObject([
        {
          body: "Finance approves emergencies, but I'd like to end the interview now.",
          delivery: null,
        },
        { body: "Understood. Thank you for your time.", delivery: "pending" },
      ]);
    } finally {
      await app.close();
    }
  });

  it("closes on a clear caller stop even when there is no full model window", async () => {
    const { call, admission, invite } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const analyze = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>();
    const { discovery } = localDiscoveryFor(analyze);
    const { app, ws } = await application(
      vi.fn<VoiceModel>(),
      3,
      4000,
      discovery,
    );
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      const frames: unknown[] = [];
      socket.on("message", (data) => frames.push(JSON.parse(String(data))));
      const closed = once(socket, "close");
      speak(socket, "I think that's enough for today.");
      await closed;
      expect(frames).toEqual([
        expect.objectContaining({
          type: "text",
          token: "Understood. Thank you for your time.",
        }),
        expect.objectContaining({ type: "end" }),
      ]);
      expect(analyze).not.toHaveBeenCalled();
      const { rows } = await pool.query<{ body: string }>(
        "SELECT body FROM handovr_m1.turns WHERE interview_id = $1 AND role = 'user'",
        [invite.interviewId],
      );
      expect(rows).toEqual([{ body: "I think that's enough for today." }]);
      expect((await state(call))?.state.terminationReason).toBe("completed");
    } finally {
      await app.close();
    }
  });

  it.each([
    "scope_conflict",
    "revision_conflict",
    "commit_unconfirmed",
    "configuration_error",
  ] as const)(
    "ends a current %s without leaving the socket waiting or claiming a save",
    async (reason) => {
      const { call, admission } = await inviteAndAdmit();
      await repository.consent(call, admission.step, true);
      const discovery = vi
        .fn<CompletedTurnDiscovery>()
        .mockResolvedValue({ kind: "failure", reason });
      const { app, ws } = await application(
        vi.fn<VoiceModel>(),
        30,
        1000,
        discovery,
      );
      try {
        const socket = await verifiedSetup(ws, call, admission.step);
        const frames: unknown[] = [];
        socket.on("message", (data) => frames.push(JSON.parse(String(data))));
        const closed = once(socket, "close");
        speak(socket, "Finance verifies the request.");
        await closed;
        expect(frames).toEqual([
          expect.objectContaining({
            type: "text",
            token:
              "I’m having trouble continuing the interview. We’ll finish here for now.",
          }),
          expect.objectContaining({ type: "end" }),
        ]);
        expect(discovery).toHaveBeenCalledTimes(1);
      } finally {
        await app.close();
      }
    },
  );

  it("suppresses stale failure output when a newer caller stop cancels discovery", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const started = deferred<AbortSignal>();
    const release = deferred<void>();
    const discovery = vi
      .fn<CompletedTurnDiscovery>()
      .mockImplementation(async (_input, { signal, requestsRemaining }) => {
        if (requestsRemaining === 0)
          return {
            kind: "close",
            reason: "caller_stop",
            speech: "Understood. Thank you for your time.",
          };
        started.resolve(signal);
        await release.promise;
        return { kind: "failure", reason: "commit_unconfirmed" };
      });
    const { app, ws } = await application(
      vi.fn<VoiceModel>(),
      30,
      1000,
      discovery,
    );
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      const frames: unknown[] = [];
      socket.on("message", (data) => frames.push(JSON.parse(String(data))));
      const closed = once(socket, "close");
      speak(socket, "An owner needs to check approvals.");
      const signal = await started.promise;
      const cancelled = once(signal, "abort");
      speak(socket, "Thanks, I’m done.");
      await cancelled;
      release.resolve();
      await closed;
      expect(frames).toEqual([
        expect.objectContaining({
          type: "text",
          token: "Understood. Thank you for your time.",
        }),
        expect.objectContaining({ type: "end" }),
      ]);
      expect(discovery).toHaveBeenCalledTimes(2);
      expect(discovery.mock.calls[1]?.[1].requestsRemaining).toBe(0);
    } finally {
      release.resolve();
      await app.close();
    }
  });

  it("keeps evidence-only shutdown drain separate from graph analysis", async () => {
    const { call, admission, invite } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const discovery = vi.fn<CompletedTurnDiscovery>();
    const { app, ws } = await application(
      vi.fn<VoiceModel>(),
      30,
      config.OPENAI_TIMEOUT_MS,
      discovery,
    );
    const pause = pauseEvidence();
    const log = vi.spyOn(app.log, "info");
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      speak(socket, "Evidence admitted before the connection closes.");
      await pause.entered;
      speak(socket, "Eligible evidence queued for shutdown.");
      await socketBarrier(socket);
      const closed = once(socket, "close");
      socket.terminate();
      await closed;
      await vi.waitFor(() =>
        expect(log).toHaveBeenCalledWith(
          expect.objectContaining({ event: "voice_input_closed" }),
        ),
      );
      pause.release();
      await vi.waitFor(async () =>
        expect((await state(call))?.state.status).toBe("interrupted"),
      );
      const turns = await pool.query<{ body: string }>(
        "SELECT body FROM handovr_m1.turns WHERE interview_id = $1 AND role = 'user' ORDER BY sequence",
        [invite.interviewId],
      );
      expect(turns.rows.map((row) => row.body)).toEqual([
        "Evidence admitted before the connection closes.",
        "Eligible evidence queued for shutdown.",
      ]);
      expect(discovery).not.toHaveBeenCalled();
    } finally {
      pause.release();
      await app.close();
      pause.spy.mockRestore();
    }
  });

  it("closes the local Relay interview on a caller stop without making a discovery model request", async () => {
    const { call, admission, invite } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const analyze = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>();
    const { discovery, simulated } = localDiscoveryFor(analyze);
    const { app, ws } = await application(
      vi.fn<VoiceModel>(),
      30,
      config.OPENAI_TIMEOUT_MS,
      discovery,
    );
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      const messages: unknown[] = [];
      socket.on("message", (data) => {
        messages.push(JSON.parse(String(data)) as unknown);
      });
      speak(socket, "Please stop the interview.");
      await vi.waitFor(() =>
        expect(messages).toContainEqual(
          expect.objectContaining({ type: "end" }),
        ),
      );
      expect(messages).toContainEqual(
        expect.objectContaining({
          type: "text",
          token: "Understood. Thank you for your time.",
        }),
      );
      expect((await state(call))?.state.status).toBe("completed");
      expect(analyze).not.toHaveBeenCalled();
      expect(simulated.inspect(invite)?.turns).toMatchObject([
        { text: "Please stop the interview.", finalTranscript: true },
      ]);
    } finally {
      await app.close();
    }
  });

  it("R02 asks termination clarification below the model window and resumes on a clear no", async () => {
    const { call, admission, invite } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const analyze = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>();
    const { discovery } = localDiscoveryFor(analyze);
    const { app, ws } = await application(
      vi.fn<VoiceModel>(),
      5,
      6000,
      discovery,
    );
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      const clarification = nextFrame(socket);
      speak(socket, "Should we finish here?");
      expect(await clarification).toMatchObject({
        type: "text",
        token: "Would you like to end the interview here?",
      });
      const resumed = nextFrame(socket);
      speak(socket, "No.");
      expect(await resumed).toMatchObject({
        type: "text",
        token: "Could you continue describing the process?",
      });
      expect((await state(call))?.state).toMatchObject({
        status: "active",
        consentStatus: "granted",
      });
      expect(analyze).not.toHaveBeenCalled();
      // The WebSocket frame can arrive before PostgreSQL commits the submission marker.
      await vi.waitFor(async () => {
        const rows = await pool.query<{
          body: string;
          delivery: string | null;
        }>(
          "SELECT body, delivery FROM handovr_m1.turns WHERE interview_id = $1 ORDER BY sequence",
          [invite.interviewId],
        );
        expect(rows.rows.slice(-4)).toEqual([
          { body: "Should we finish here?", delivery: null },
          {
            body: "Would you like to end the interview here?",
            delivery: "pending",
          },
          { body: "No.", delivery: null },
          {
            body: "Could you continue describing the process?",
            delivery: "pending",
          },
        ]);
      });
    } finally {
      await app.close();
    }
  });

  it("R02 asks termination clarification with the model budget spent after a failure", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const analyze = vi
      .fn<DiscoveryAnalysisModel["analyzeTurn"]>()
      .mockResolvedValue({ ok: false, category: "rate_limit" });
    const { discovery } = localDiscoveryFor(analyze);
    const { app, ws } = await application(
      vi.fn<VoiceModel>(),
      30,
      1000,
      discovery,
      1,
    );
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      const recovery = nextFrame(socket);
      speak(socket, "The Finance team checks the request.");
      expect(await recovery).toMatchObject({
        token: "Could you repeat the main point of your last answer?",
      });
      const clarification = nextFrame(socket);
      speak(socket, "Should we finish here?");
      expect(await clarification).toMatchObject({
        token: "Would you like to end the interview here?",
      });
      const frames: unknown[] = [];
      socket.on("message", (data) => frames.push(JSON.parse(String(data))));
      const closed = once(socket, "close");
      speak(socket, "Yes, please.");
      await closed;
      expect(frames).toEqual([
        expect.objectContaining({
          type: "text",
          token: "Understood. Thank you for your time.",
        }),
        expect.objectContaining({ type: "end" }),
      ]);
      expect((await state(call))?.state).toMatchObject({
        status: "completed",
        consentStatus: "granted",
      });
      expect(analyze).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });

  it("R02 suppresses a stale termination clarification after withdrawal", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const analyze = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>();
    const { discovery } = localDiscoveryFor(analyze);
    const ready = deferred<void>();
    const release = deferred<void>();
    const delayed: CompletedTurnDiscovery = async (input, control) => {
      const outcome = await discovery(input, control);
      expect(outcome.kind).toBe("clarify_intent");
      ready.resolve();
      await release.promise;
      return outcome;
    };
    const { app, ws } = await application(
      vi.fn<VoiceModel>(),
      30,
      1000,
      delayed,
    );
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      speak(socket, "Should we finish here?");
      await ready.promise;
      const frames: unknown[] = [];
      socket.on("message", (data) => frames.push(JSON.parse(String(data))));
      const closed = once(socket, "close");
      socket.send(JSON.stringify({ type: "dtmf", digit: "9" }));
      await socketBarrier(socket);
      release.resolve();
      await closed;
      expect(frames).toEqual([expect.objectContaining({ type: "end" })]);
      expect(analyze).not.toHaveBeenCalled();
      expect((await state(call))?.state).toMatchObject({
        status: "cancelled",
        consentStatus: "withdrawn",
      });
    } finally {
      release.resolve();
      await app.close();
    }
  });

  it("keeps the session deadline controlling in the local discovery path", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const discovery = vi.fn<CompletedTurnDiscovery>();
    const { app, ws } = await application(
      vi.fn<VoiceModel>(),
      1,
      1200,
      discovery,
    );
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      const ending = nextFrame(socket);
      speak(socket, "The turn arrived without enough time for an analysis.");
      expect(await ending).toMatchObject({
        type: "end",
        handoffData: '{"reasonCode":"timeout"}',
      });
      expect(discovery).not.toHaveBeenCalled();
      expect((await state(call))?.state.terminationReason).toBe("timeout");
    } finally {
      await app.close();
    }
  });

  it("ends gracefully at the configured duration and rejects reconnect attempts", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const { app, ws } = await application(vi.fn<VoiceModel>(), 3);
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      expect(await nextFrame(socket)).toMatchObject({
        type: "end",
        handoffData: '{"reasonCode":"timeout"}',
      });
      expect((await state(call))?.state).toMatchObject({
        status: "completed",
        terminationReason: "timeout",
      });
      const reopened = await connect(ws);
      const closed = once(reopened, "close");
      reopened.send(JSON.stringify(setup(call, sid("VX"), admission.step)));
      expect(await closed).toEqual([1008, expect.anything()]);
    } finally {
      await app.close();
    }
  });

  async function socketBarrier(socket: WebSocket) {
    const pong = once(socket, "pong");
    socket.ping();
    await pong;
  }

  function pauseEvidence() {
    const entered = deferred<void>();
    const release = deferred<void>();
    const original = VoiceStore.prototype.persistAcceptedEvidence;
    const spy = vi
      .spyOn(VoiceStore.prototype, "persistAcceptedEvidence")
      .mockImplementationOnce(async function (this: VoiceStore, ...args) {
        entered.resolve();
        await release.promise;
        return original.apply(this, args);
      });
    return { entered: entered.promise, release: release.resolve, spy };
  }

  it.each([false, true])(
    "drains queued final frames on disconnect (competing terminal callback %s)",
    async (callback) => {
      const { invite, call, admission } = await inviteAndAdmit();
      await repository.consent(call, admission.step, true);
      const model = vi.fn<VoiceModel>();
      const { app, ws } = await application(model);
      const paused = pauseEvidence();
      const trace = vi.spyOn(app.log, "info");
      try {
        const socket = await verifiedSetup(ws, call, admission.step);
        speak(socket, "We check the form.");
        await paused.entered;
        speak(socket, "We check the form.");
        speak(socket, "Finance also signs it.");
        speak(socket, "Partial content", false);
        await socketBarrier(socket);
        if (callback)
          expect((await sendTerminal(app, call)).statusCode).toBe(204);
        socket.terminate();
        await vi.waitFor(() =>
          expect(trace).toHaveBeenCalledWith(
            expect.objectContaining({
              event: "voice_input_closed",
              reason: "disconnect",
            }),
          ),
        );
        paused.release();
        await vi.waitFor(async () => {
          const result = await pool.query<{ body: string }>(
            "SELECT body FROM handovr_m1.turns WHERE interview_id = $1 AND role = 'user' ORDER BY sequence",
            [invite.interviewId],
          );
          expect(result.rows.map((row) => row.body)).toEqual([
            "We check the form.",
            "We check the form.",
            "Finance also signs it.",
          ]);
          expect((await state(call))?.state.status).toBe(
            callback ? "completed" : "interrupted",
          );
        });
        expect(model).not.toHaveBeenCalled();
      } finally {
        paused.release();
        await app.close();
        paused.spy.mockRestore();
      }
    },
  );

  it("fences the evidence-only path by receipt, scope, ordering and consent", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const session = await repository.start(
      call,
      sid("VX"),
      admission.step,
      () => 30,
    );
    if (!session) throw new Error("Missing session");
    const evidence = (sequence: number) => {
      const prompt = normalizeRelayEvent(
        session,
        sequence,
        new Date().toISOString(),
        {
          type: "prompt",
          last: true,
          lang: "en-US",
          voicePrompt: "Repeatable submitted evidence",
        },
      );
      const receipt =
        prompt?.type === "final_transcript" && acceptEvidence(session, prompt);
      if (!receipt) throw new Error("Missing receipt");
      return receipt;
    };
    const first = evidence(2);
    const second = evidence(3);
    const stale = evidence(4);
    for (const unowned of [
      { ...session, sessionSid: sid("VX") },
      { ...session, projectId: "project:other" },
      { ...session, interviewId: "interview:other" },
    ])
      expect(
        await repository.persistAcceptedEvidence(unowned, [first], () => true),
      ).toEqual([]);
    expect(
      await repository.persistAcceptedEvidence(
        session,
        [{ ...first }],
        () => true,
      ),
    ).toEqual([]);
    await otherInstance.end(call, "completed", "completed");
    expect(
      await repository.persistAcceptedEvidence(
        session,
        [evidence(5)],
        () => true,
      ),
    ).toEqual([]);
    expect(
      await repository.persistAcceptedEvidence(
        session,
        [first, first],
        () => true,
      ),
    ).toEqual([first.eventId]);
    expect(
      await repository.persistAcceptedEvidence(session, [first], () => true),
    ).toEqual([]);
    let checks = 0;
    expect(
      await repository.persistAcceptedEvidence(
        session,
        [second],
        () => ++checks === 1,
      ),
    ).toEqual([]);
    expect(
      (
        await pool.query(
          "SELECT event_id FROM handovr_m1.turns WHERE session_sid = $1",
          [session.sessionSid],
        )
      ).rows,
    ).toEqual([{ event_id: first.eventId }]);
    await pool.query(
      "UPDATE handovr_m1.calls SET closed_at = closed_at - interval '6 seconds' WHERE sid = $1",
      [call],
    );
    expect(
      await repository.persistAcceptedEvidence(session, [stale], () => true),
    ).toEqual([]);
    expect(await otherInstance.withdrawConsent(session, 6)).toBe(true);
    await pool.query(
      "UPDATE handovr_m1.calls SET closed_at = clock_timestamp() WHERE sid = $1",
      [call],
    );
    expect(
      await repository.persistAcceptedEvidence(session, [second], () => true),
    ).toEqual([]);
    expect((await state(call))?.state).toMatchObject({
      status: "completed",
      consentStatus: "withdrawn",
    });
  });

  it("drops queued evidence on local withdrawal, retries once, and preserves the competing callback outcome", async () => {
    const { invite, call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const model = vi.fn<VoiceModel>();
    const { app, ws } = await application(model);
    const paused = pauseEvidence();
    const withdraw = vi
      .spyOn(VoiceStore.prototype, "withdrawConsent")
      .mockRejectedValueOnce(new Error("fixture temporary database failure"));
    const trace = vi.spyOn(app.log, "info");
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      speak(socket, "Uncommitted before withdrawal.");
      await paused.entered;
      const end = nextFrame(socket);
      socket.send(JSON.stringify({ type: "dtmf", digit: "9" }));
      speak(socket, "After withdrawal.");
      await vi.waitFor(() =>
        expect(trace).toHaveBeenCalledWith(
          expect.objectContaining({
            event: "voice_input_closed",
            reason: "withdraw",
          }),
        ),
      );
      expect((await sendTerminal(app, call)).statusCode).toBe(204);
      paused.release();
      expect(await end).toMatchObject({
        type: "end",
        handoffData: '{"reasonCode":"withdraw"}',
      });
      expect(withdraw).toHaveBeenCalledTimes(2);
      expect((await state(call))?.state).toMatchObject({
        status: "completed",
        consentStatus: "withdrawn",
      });
      expect(
        (
          await pool.query(
            "SELECT body FROM handovr_m1.turns WHERE interview_id = $1 AND role = 'user'",
            [invite.interviewId],
          )
        ).rows,
      ).toEqual([]);
      expect(model).not.toHaveBeenCalled();
    } finally {
      paused.release();
      await app.close();
      paused.spy.mockRestore();
      withdraw.mockRestore();
    }
  });

  function abortAwareModel() {
    const started = deferred<AbortSignal>();
    const stopped = deferred<void>();
    const model = vi.fn<VoiceModel>(async (_history, signal) => {
      started.resolve(signal);
      await once(signal, "abort");
      stopped.resolve();
      return goodResponse; // Simulate a transport resolving late.
    });
    return { model, started: started.promise, stopped: stopped.promise };
  }

  it("reports unconfirmed durable withdrawal and keeps discovery stopped after both writes fail", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const work = abortAwareModel();
    const { app, ws } = await application(work.model);
    const withdraw = vi
      .spyOn(VoiceStore.prototype, "withdrawConsent")
      .mockRejectedValue(new Error("fixture unavailable"));
    const trace = vi.spyOn(app.log, "info");
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      const frames: string[] = [];
      socket.on("message", (frame) => frames.push(String(frame)));
      speak(socket, "We review requests.");
      const signal = await work.started;
      const closed = once(socket, "close");
      socket.send(JSON.stringify({ type: "dtmf", digit: "9" }));
      speak(socket, "After withdrawal.");
      expect(await closed).toEqual([1008, expect.anything()]);
      expect(signal.aborted).toBe(true);
      expect(work.model).toHaveBeenCalledTimes(1);
      expect(withdraw).toHaveBeenCalledTimes(2);
      expect(frames).toEqual([]);
      expect(trace).toHaveBeenCalledWith(
        expect.objectContaining({ event: "voice_withdrawal_unconfirmed" }),
      );
    } finally {
      await app.close();
      withdraw.mockRestore();
    }
  });

  it.each(["terminal", "withdrawal", "ownership", "database failure"] as const)(
    "aborts model work on cross-invocation %s and suppresses a late response",
    async (loss) => {
      const { call, admission, invite } = await inviteAndAdmit();
      await repository.consent(call, admission.step, true);
      const work = abortAwareModel();
      const { app, ws } = await application(work.model);
      const isLive = vi.spyOn(VoiceStore.prototype, "isLive");
      try {
        const socket = await verifiedSetup(ws, call, admission.step);
        const end = nextFrame(socket);
        speak(socket, "We check supplier records.");
        const signal = await work.started;
        if (loss === "terminal")
          expect((await sendTerminal(app, call)).statusCode).toBe(204);
        else if (loss === "database failure")
          isLive.mockRejectedValueOnce(new Error("fixture unavailable"));
        else if (loss === "ownership") {
          await pool.query(
            "UPDATE handovr_m1.interviews SET revision = revision + 1 WHERE id = $1",
            [invite.interviewId],
          );
        } else {
          const {
            rows: [binding],
          } = await pool.query<{
            session_sid: string;
            revision: number;
            trace_id: string;
          }>(
            "SELECT i.session_sid, i.revision, c.trace_id FROM handovr_m1.interviews i JOIN handovr_m1.calls c ON i.call_sid = c.sid WHERE i.id = $1",
            [invite.interviewId],
          );
          if (!binding) throw new Error("Missing session binding");
          expect(
            await otherInstance.withdrawConsent(
              {
                callSid: call,
                sessionSid: binding.session_sid,
                projectId: invite.projectId,
                interviewId: invite.interviewId,
                revision: binding.revision,
                traceId: binding.trace_id,
                startedAt: 0,
                liveUntil: 0,
              },
              9,
            ),
          ).toBe(true);
        }
        await work.stopped;
        expect(signal.aborted).toBe(true);
        expect(await end).toMatchObject({ type: "end" });
        const checks = isLive.mock.calls.length;
        await delay(170);
        expect(isLive).toHaveBeenCalledTimes(checks);
        expect(
          (
            await pool.query(
              "SELECT body FROM handovr_m1.turns WHERE interview_id = $1 AND role = 'assistant'",
              [invite.interviewId],
            )
          ).rows,
        ).toEqual([{ body: expect.stringContaining("Handovr") }]);
      } finally {
        await app.close();
        isLive.mockRestore();
      }
    },
  );

  it("honors signed socket withdrawal after the durable-closure watcher stops ordinary discovery", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const work = abortAwareModel();
    const { app, ws } = await application(work.model);
    const entered = deferred<void>();
    const release = deferred<void>();
    const end = VoiceStore.prototype.end;
    const closing = vi
      .spyOn(VoiceStore.prototype, "end")
      .mockImplementation(async function (this: VoiceStore, ...args) {
        if (args[3]) {
          entered.resolve();
          await release.promise;
          throw new Error(
            "fixture ordinary closure failed while the privacy event arrived",
          );
        }
        return end.apply(this, args);
      });
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      speak(socket, "We validate payment details.");
      const signal = await work.started;
      expect((await sendTerminal(app, call)).statusCode).toBe(204);
      await entered.promise;
      const ended = nextFrame(socket);
      socket.send(JSON.stringify({ type: "dtmf", digit: "9" }));
      await socketBarrier(socket);
      release.resolve();
      expect(await ended).toMatchObject({
        type: "end",
        handoffData: '{"reasonCode":"withdraw"}',
      });
      expect(signal.aborted).toBe(true);
      expect((await state(call))?.state).toMatchObject({
        status: "completed",
        terminationReason: "completed",
        consentStatus: "withdrawn",
      });
    } finally {
      release.resolve();
      await app.close();
      closing.mockRestore();
    }
  });

  it("stops eligibility polling after model success and a recoverable model failure", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const model = vi
      .fn<VoiceModel>()
      .mockResolvedValueOnce(goodResponse)
      .mockResolvedValueOnce({ ok: false, reason: "provider_unavailable" });
    const { app, ws } = await application(model);
    const isLive = vi.spyOn(VoiceStore.prototype, "isLive");
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      for (const speech of [
        "We approve the order.",
        "Someone reviews the receipt.",
      ]) {
        const response = nextFrame(socket);
        speak(socket, speech);
        expect(await response).toMatchObject({ type: "text" });
        const checks = isLive.mock.calls.length;
        await delay(170);
        expect(isLive).toHaveBeenCalledTimes(checks);
      }
    } finally {
      await app.close();
      isLive.mockRestore();
    }
  });

  it("signed consent retries replay only the matching pending affirmative decision", async () => {
    const { call, admission } = await inviteAndAdmit();
    const { app } = await application(vi.fn<VoiceModel>());
    const consent = (digits: string, callSid = call, step = admission.step) =>
      app.inject(
        signedForm("/api/voice/consent?step=" + step, {
          AccountSid: config.TWILIO_ACCOUNT_SID,
          CallSid: callSid,
          Digits: digits,
        }),
      );
    try {
      expect((await consent("1", sid())).body).not.toContain(
        "ConversationRelay",
      );
      expect((await consent("1", call, randomUUID())).body).not.toContain(
        "ConversationRelay",
      );
      expect((await consent("1")).body).toContain("ConversationRelay");
      const granted = await state(call);
      expect((await consent("1")).body).toContain("ConversationRelay");
      expect(await state(call)).toEqual(granted);
      const conflict = await inviteAndAdmit();
      expect(
        (await consent("1", conflict.call, conflict.admission.step)).body,
      ).toContain("ConversationRelay");
      expect(
        (await consent("2", conflict.call, conflict.admission.step)).body,
      ).not.toContain("ConversationRelay");
      expect(
        (await consent("1", conflict.call, conflict.admission.step)).body,
      ).not.toContain("ConversationRelay");
      expect(
        await repository.start(
          conflict.call,
          sid("VX"),
          conflict.admission.step,
          () => 30,
        ),
      ).toBeUndefined();
      expect((await state(conflict.call))?.state).toMatchObject({
        status: "cancelled",
        consentStatus: "granted",
      });
      const session = await otherInstance.start(
        call,
        sid("VX"),
        admission.step,
        () => 30,
      );
      if (!session) throw new Error("Missing session");
      expect((await consent("1")).body).not.toContain("ConversationRelay");
      await otherInstance.end(call, "completed", "completed");
      expect((await consent("1")).body).not.toContain("ConversationRelay");
      expect(await otherInstance.withdrawConsent(session, 8)).toBe(true);
      expect((await consent("1")).body).not.toContain("ConversationRelay");
    } finally {
      await app.close();
    }
  });

  it("serializes concurrent contradictory consent decisions and replays only the recorded result", async () => {
    const { call, admission } = await inviteAndAdmit();
    const [accept, decline] = await Promise.all([
      repository.consent(call, admission.step, true),
      otherInstance.consent(call, admission.step, false),
    ]);
    const recorded = await state(call);
    expect(decline).toEqual({ kind: "ended" });
    expect(recorded?.revision).toBe(accept.kind === "connect" ? 3 : 2);
    expect(recorded?.state).toMatchObject({
      status: "cancelled",
      consentStatus: accept.kind === "connect" ? "granted" : "declined",
    });
    expect(await otherInstance.consent(call, admission.step, true)).toEqual({
      kind: "ended",
    });
    expect(await repository.consent(call, admission.step, false)).toEqual(
      decline,
    );
    expect(await state(call)).toEqual(recorded);
  });

  it.each(["withdrawal first", "concurrent"] as const)(
    "keeps withdrawal metadata stable when writes are %s",
    async (ordering) => {
      const { call, admission, invite } = await inviteAndAdmit();
      const other = await inviteAndAdmit();
      await repository.consent(call, admission.step, true);
      const session = await repository.start(
        call,
        sid("VX"),
        admission.step,
        () => 30,
      );
      if (!session) throw new Error("Missing session");
      expect(
        await repository.withdrawConsent({ ...session, callSid: sid() }, 3),
      ).toBe(false);
      expect(
        await repository.withdrawConsent(
          { ...session, sessionSid: sid("VX") },
          3,
        ),
      ).toBe(false);
      expect(
        await repository.withdrawConsent(
          { ...session, interviewId: other.invite.interviewId },
          3,
        ),
      ).toBe(false);
      const withdrawal = repository.withdrawConsent(session, 4);
      const close = () => otherInstance.end(call, "completed", "completed");
      if (ordering === "concurrent") await Promise.all([withdrawal, close()]);
      else {
        expect(await withdrawal).toBe(true);
        await close();
      }
      const metadata = () =>
        pool.query(
          "SELECT revision, state, withdrawn_at, withdrawal_event_id, withdrawal_session_sid, withdrawal_disclosure_version FROM handovr_m1.interviews WHERE id = $1",
          [invite.interviewId],
        );
      const { rows: first } = await metadata();
      expect(first[0]?.state).toMatchObject({
        consentStatus: "withdrawn",
        consentRecord: { scopeAccepted: true },
      });
      expect(first[0]).toMatchObject({
        withdrawn_at: expect.any(Date),
        withdrawal_session_sid: session.sessionSid,
        withdrawal_disclosure_version: "m1-en-1",
        withdrawal_event_id: "withdrawal:" + session.sessionSid + "_4",
      });
      expect(await otherInstance.withdrawConsent(session, 5)).toBe(true);
      await close();
      expect((await metadata()).rows).toEqual(first);
      expect(await repository.isLive(session)).toBe(false);
    },
  );

  it("enforces the requested duration independently of speech and skips models without enough budget", async () => {
    const { call, admission, invite } = await inviteAndAdmit(repository, 1);
    await repository.consent(call, admission.step, true);
    expect(
      await repository.start(call, sid("VX"), admission.step, () => 0),
    ).toBeUndefined();
    const model = vi.fn<VoiceModel>();
    const { app, ws } = await application(model);
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      const end = nextFrame(socket);
      speak(socket, "This evidence does not extend the duration.");
      expect(await end).toMatchObject({
        type: "end",
        handoffData: '{"reasonCode":"timeout"}',
      });
      expect((await state(call))?.state.terminationReason).toBe("timeout");
      expect(model).not.toHaveBeenCalled();
      const evidence = await pool.query(
        "SELECT body FROM handovr_m1.turns WHERE interview_id = $1 AND role = 'user'",
        [invite.interviewId],
      );
      expect(evidence.rows).toEqual([
        { body: "This evidence does not extend the duration." },
      ]);
    } finally {
      await app.close();
    }
  });

  it("cancels outstanding model work at the fixed duration deadline", async () => {
    const { call, admission } = await inviteAndAdmit(repository, 2);
    await repository.consent(call, admission.step, true);
    const work = abortAwareModel();
    const { app, ws } = await application(work.model, 30, 300);
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      const ended = nextFrame(socket);
      speak(socket, "We check it.");
      const signal = await work.started;
      expect(await ended).toMatchObject({
        type: "end",
        handoffData: '{"reasonCode":"timeout"}',
      });
      expect(signal.aborted).toBe(true);
    } finally {
      await app.close();
    }
  });

  function expectNonCacheable(headers: unknown) {
    expect(headers).toMatchObject({
      "cache-control": expect.stringContaining("no-store"),
      "cdn-cache-control": "no-store",
      "vercel-cdn-cache-control": "no-store",
      vary: "Authorization",
    });
  }

  it("dispatch always disables caching, rejects HEAD and fences concurrent authorized invocations", async () => {
    const app = Fastify();
    protectDispatch(app);
    addDispatchRoute(app, pool, config.CRON_SECRET);
    const id = await enqueueDemoJob(pool);
    const authorized = { authorization: "Bearer " + config.CRON_SECRET };
    try {
      for (const [method, headers, status] of [
        ["GET", {}, 401],
        ["GET", { authorization: "Bearer incorrect" }, 401],
        ["HEAD", authorized, 405],
        ["POST", authorized, 405],
      ] as const) {
        const reply = await app.inject({ url: dispatchPath, method, headers });
        expect(reply.statusCode).toBe(status);
        expectNonCacheable(reply.headers);
        expect(reply.body).not.toContain(config.CRON_SECRET);
      }
      const before = await pool.query(
        "SELECT attempt, completed_at FROM handovr_m1.jobs WHERE id = $1",
        [id],
      );
      expect(before.rows).toEqual([{ attempt: 0, completed_at: null }]);
      const results = await Promise.all(
        [1, 2].map(() =>
          app.inject({ url: dispatchPath, headers: authorized }),
        ),
      );
      expect(results.map((reply) => reply.json().completed).sort()).toEqual([
        false,
        true,
      ]);
      results.forEach((reply) => expectNonCacheable(reply.headers));
      const completed = await pool.query(
        "SELECT attempt, completed_at FROM handovr_m1.jobs WHERE id = $1",
        [id],
      );
      expect(completed.rows).toEqual([
        { attempt: 1, completed_at: expect.any(Date) },
      ]);
      const empty = await app.inject({
        url: dispatchPath,
        headers: authorized,
      });
      expect(empty.json()).toEqual({ completed: false });
      expectNonCacheable(empty.headers);
      expect(
        (
          await pool.query(
            "SELECT attempt, completed_at FROM handovr_m1.jobs WHERE id = $1",
            [id],
          )
        ).rows,
      ).toEqual(completed.rows);
    } finally {
      await app.close();
    }
  });

  it("dispatch SQL failures remain non-cacheable", async () => {
    const app = Fastify();
    const unavailable = openVoicePool(url!);
    await unavailable.end();
    protectDispatch(app);
    addDispatchRoute(app, unavailable, config.CRON_SECRET);
    try {
      const reply = await app.inject({
        url: dispatchPath,
        headers: { authorization: "Bearer " + config.CRON_SECRET },
      });
      expect(reply.statusCode).toBe(503);
      expectNonCacheable(reply.headers);
      expect(reply.body).not.toContain(config.CRON_SECRET);
    } finally {
      await app.close();
    }
  });

  it("promotes a completed prompt received after durable activation and before setup returns", async () => {
    const { call, admission, invite } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const entered = deferred<void>();
    const release = deferred<void>();
    const original = VoiceStore.prototype.start;
    const spy = vi
      .spyOn(VoiceStore.prototype, "start")
      .mockImplementationOnce(async function (this: VoiceStore, ...args) {
        const session = await original.apply(this, args);
        entered.resolve();
        await release.promise;
        return session;
      });
    const model = vi.fn<VoiceModel>().mockResolvedValue(goodResponse);
    const { app, ws } = await application(model);
    try {
      const socket = await connect(ws);
      const relay = sid("VX");
      socket.send(JSON.stringify(setup(call, relay, admission.step)));
      await entered.promise;
      speak(socket, "We review the ledger.");
      speak(socket, "Partial while establishing", false);
      speak(socket, "We review the ledger.");
      await socketBarrier(socket);
      const lastProvisionalReceipt = Date.now();
      await vi.waitFor(() =>
        expect(Date.now()).toBeGreaterThan(lastProvisionalReceipt),
      );
      expect(model).not.toHaveBeenCalled();
      const greeting = nextFrame(socket);
      release.resolve();
      expect(await greeting).toMatchObject({ type: "text" });
      speak(socket, "Live answer in order");
      await vi.waitFor(async () => {
        const rows = await pool.query<{
          body: string;
          event_id: string;
          recorded_at: Date;
        }>(
          "SELECT body, event_id, recorded_at FROM handovr_m1.turns WHERE interview_id = $1 AND role = 'user' ORDER BY sequence",
          [invite.interviewId],
        );
        expect(rows.rows.map(({ body, event_id }) => [body, event_id])).toEqual(
          [
            ["We review the ledger.", "voice:" + relay + "_2"],
            ["We review the ledger.", "voice:" + relay + "_4"],
            ["Live answer in order", "voice:" + relay + "_5"],
          ],
        );
        expect(
          rows.rows
            .slice(0, 2)
            .every(
              (turn) => turn.recorded_at.getTime() <= lastProvisionalReceipt,
            ),
        ).toBe(true);
      });
      socket.terminate();
    } finally {
      release.resolve();
      await app.close();
      spy.mockRestore();
    }
  });

  it("does not activate when pending setup is cancelled before the authoritative write", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const entered = deferred<void>();
    const release = deferred<void>();
    const original = VoiceStore.prototype.start;
    const spy = vi
      .spyOn(VoiceStore.prototype, "start")
      .mockImplementationOnce(async function (this: VoiceStore, ...args) {
        entered.resolve();
        await release.promise;
        return original.apply(this, args);
      });
    const model = vi.fn<VoiceModel>();
    const { app, ws } = await application(model);
    const log = vi.spyOn(app.log, "info");
    try {
      const socket = await connect(ws);
      socket.send(JSON.stringify(setup(call, sid("VX"), admission.step)));
      await entered.promise;
      const closed = once(socket, "close");
      socket.send(JSON.stringify({ type: "dtmf", digit: "9" }));
      await vi.waitFor(() =>
        expect(log).toHaveBeenCalledWith(
          expect.objectContaining({ event: "voice_input_closed" }),
        ),
      );
      release.resolve();
      await closed;
      expect((await state(call))?.state).toMatchObject({
        status: "awaiting_consent",
        consentStatus: "granted",
      });
      expect(model).not.toHaveBeenCalled();
    } finally {
      release.resolve();
      await app.close();
      spy.mockRestore();
    }
  });

  it("bounds a PostgreSQL row-lock wait by the operation deadline", async () => {
    const { call } = await inviteAndAdmit();
    const locked = await pool.connect();
    try {
      await locked.query("BEGIN");
      await locked.query(
        "SELECT sid FROM handovr_m1.calls WHERE sid = $1 FOR UPDATE",
        [call],
      );
      const start = performance.now();
      await expect(
        transaction(
          pool,
          (client) =>
            client.query(
              "SELECT sid FROM handovr_m1.calls WHERE sid = $1 FOR UPDATE",
              [call],
            ),
          { at: start + 150 },
        ),
      ).rejects.toThrow();
      expect(performance.now() - start).toBeLessThan(900);
    } finally {
      await locked.query("ROLLBACK");
      locked.release();
    }
  });

  function pauseSetup(position: "before" | "after", uncertain = false) {
    const entered = deferred<void>();
    const release = deferred<void>();
    const start = VoiceStore.prototype.start;
    const spy = vi
      .spyOn(VoiceStore.prototype, "start")
      .mockImplementationOnce(async function (this: VoiceStore, ...args) {
        if (position === "before") {
          entered.resolve();
          await release.promise;
          return start.apply(this, args);
        }
        const session = await start.apply(this, args);
        entered.resolve();
        await release.promise;
        if (uncertain && session) throw new UnconfirmedSetup(session);
        return session;
      });
    return { entered: entered.promise, release: release.resolve, spy };
  }

  it("rejects preactivation evidence without rewriting its receipt time, then handles a live prompt", async () => {
    const { call, admission, invite } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const pause = pauseSetup("before");
    const model = vi.fn<VoiceModel>().mockResolvedValue(goodResponse);
    const { app, ws } = await application(model);
    const log = vi.spyOn(app.log, "info");
    try {
      const socket = await connect(ws);
      const greeting = nextFrame(socket);
      socket.send(JSON.stringify(setup(call, sid("VX"), admission.step)));
      await pause.entered;
      speak(socket, "Preactivation text");
      speak(socket, "Partial", false);
      await socketBarrier(socket);
      expect(model).not.toHaveBeenCalled();
      pause.release();
      expect(await greeting).toMatchObject({
        type: "text",
        token: expect.stringContaining("Handovr"),
      });
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({
          event: "voice_setup_prompt_rejected",
          category: "evidence_boundary",
          count: 1,
        }),
      );
      const response = nextFrame(socket);
      speak(socket, "Authorized answer");
      await response;
      expect(model).toHaveBeenCalledTimes(1);
      expect(model.mock.calls[0]?.[0]).toEqual(["Authorized answer"]);
      const rows = await pool.query(
        "SELECT body FROM handovr_m1.turns WHERE interview_id = $1 AND role = 'user'",
        [invite.interviewId],
      );
      expect(rows.rows).toEqual([{ body: "Authorized answer" }]);
      socket.terminate();
    } finally {
      pause.release();
      await app.close();
      pause.spy.mockRestore();
    }
  });

  it.each(["wrong CallSid", "missing consent"] as const)(
    "discards provisional prompts after setup fails with %s",
    async (fault) => {
      const { call, admission, invite } = await inviteAndAdmit();
      if (fault === "wrong CallSid")
        await repository.consent(call, admission.step, true);
      const pause = pauseSetup("before");
      const model = vi.fn<VoiceModel>();
      const { app, ws } = await application(model);
      const log = vi.spyOn(app.log, "info");
      try {
        const socket = await connect(ws);
        const frames: string[] = [];
        socket.on("message", (value) => frames.push(String(value)));
        const closed = once(socket, "close");
        socket.send(
          JSON.stringify(
            setup(
              fault === "wrong CallSid" ? sid() : call,
              sid("VX"),
              admission.step,
            ),
          ),
        );
        await pause.entered;
        speak(socket, "This provisional input is unauthorized.");
        await socketBarrier(socket);
        pause.release();
        expect(await closed).toEqual([1008, expect.anything()]);
        expect(log).toHaveBeenCalledWith(
          expect.objectContaining({
            event: "voice_setup_prompt_rejected",
            count: 1,
          }),
        );
        expect(model).not.toHaveBeenCalled();
        expect(frames).toEqual([]);
        expect((await state(call))?.state.status).toBe("awaiting_consent");
        expect(
          (
            await pool.query(
              "SELECT 1 FROM handovr_m1.turns WHERE interview_id = $1",
              [invite.interviewId],
            )
          ).rowCount,
        ).toBe(0);
      } finally {
        pause.release();
        await app.close();
        pause.spy.mockRestore();
      }
    },
  );

  it("does not establish from pre-setup withdrawal, a mismatched account, or an early disconnect", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const model = vi.fn<VoiceModel>();
    const { app, ws } = await application(model);
    const activate = vi.spyOn(VoiceStore.prototype, "start");
    try {
      const before = await connect(ws);
      const denied = once(before, "close");
      before.send(JSON.stringify({ type: "dtmf", digit: "9" }));
      before.send(JSON.stringify(setup(call, sid("VX"), admission.step)));
      await denied;

      const mismatch = await connect(ws);
      const invalid = once(mismatch, "close");
      mismatch.send(
        JSON.stringify({
          ...setup(call, sid("VX"), admission.step),
          accountSid: "AC" + "d".repeat(32),
        }),
      );
      speak(mismatch, "No account authority");
      await invalid;

      const disconnect = await connect(ws);
      const closed = once(disconnect, "close");
      disconnect.terminate();
      await closed;
      expect(activate).not.toHaveBeenCalled();
      expect(model).not.toHaveBeenCalled();
      expect((await state(call))?.state).toMatchObject({
        status: "awaiting_consent",
        consentStatus: "granted",
      });
    } finally {
      await app.close();
      activate.mockRestore();
    }
  });

  it("expires unauthenticated setup without claiming the interview", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const model = vi.fn<VoiceModel>();
    const { app, ws } = await application(model);
    const activate = vi.spyOn(VoiceStore.prototype, "start");
    try {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const socket = await connect(ws);
      const closed = once(socket, "close");
      await vi.advanceTimersByTimeAsync(6000);
      expect(await closed).toEqual([1008, expect.anything()]);
      expect(activate).not.toHaveBeenCalled();
      expect(model).not.toHaveBeenCalled();
      expect((await state(call))?.state.status).toBe("awaiting_consent");
    } finally {
      vi.useRealTimers();
      await app.close();
      activate.mockRestore();
    }
  });

  it("bounds the pending setup queue and releases provisional content on overflow", async () => {
    const { call, admission, invite } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const pause = pauseSetup("before");
    const model = vi.fn<VoiceModel>();
    const { app, ws } = await application(model);
    const log = vi.spyOn(app.log, "info");
    try {
      const socket = await connect(ws);
      const closed = once(socket, "close");
      socket.send(JSON.stringify(setup(call, sid("VX"), admission.step)));
      await pause.entered;
      for (let sequence = 0; sequence < 8; sequence++)
        speak(socket, "Repeated provisional frame");
      await vi.waitFor(() =>
        expect(log).toHaveBeenCalledWith(
          expect.objectContaining({
            event: "voice_invalid_frame",
            category: "queue_limit",
          }),
        ),
      );
      pause.release();
      expect(await closed).toEqual([1008, expect.anything()]);
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({
          event: "voice_setup_prompt_rejected",
          count: 7,
        }),
      );
      expect(model).not.toHaveBeenCalled();
      expect((await state(call))?.state.status).toBe("awaiting_consent");
      expect(
        (
          await pool.query(
            "SELECT 1 FROM handovr_m1.turns WHERE interview_id = $1",
            [invite.interviewId],
          )
        ).rowCount,
      ).toBe(0);
    } finally {
      pause.release();
      await app.close();
      pause.spy.mockRestore();
    }
  });

  it.each(["disconnect", "withdraw", "unconfirmed commit"] as const)(
    "compensates an already-written setup after local %s without greeting or promoting evidence",
    async (reason) => {
      const { call, admission, invite } = await inviteAndAdmit();
      await repository.consent(call, admission.step, true);
      const pause = pauseSetup("after", reason === "unconfirmed commit");
      const model = vi.fn<VoiceModel>();
      const { app, ws } = await application(model);
      const log = vi.spyOn(app.log, "info");
      try {
        const socket = await connect(ws);
        const frames: string[] = [];
        socket.on("message", (frame) => frames.push(String(frame)));
        const closed = once(socket, "close");
        socket.send(JSON.stringify(setup(call, sid("VX"), admission.step)));
        await pause.entered;
        expect((await state(call))?.state.status).toBe("active");
        speak(socket, "Held pending setup");
        await socketBarrier(socket);
        if (reason === "disconnect") socket.terminate();
        if (reason === "withdraw")
          socket.send(JSON.stringify({ type: "dtmf", digit: "9" }));
        if (reason !== "unconfirmed commit") {
          await vi.waitFor(() =>
            expect(log).toHaveBeenCalledWith(
              expect.objectContaining({ event: "voice_input_closed" }),
            ),
          );
        }
        pause.release();
        await vi.waitFor(async () => {
          expect((await state(call))?.state).toMatchObject({
            status:
              reason === "disconnect"
                ? "interrupted"
                : reason === "withdraw"
                  ? "cancelled"
                  : "failed",
            consentStatus: reason === "withdraw" ? "withdrawn" : "granted",
          });
        });
        expect(frames.every((frame) => JSON.parse(frame).type === "end")).toBe(
          true,
        );
        expect(model).not.toHaveBeenCalled();
        expect(
          (
            await pool.query(
              "SELECT 1 FROM handovr_m1.turns WHERE interview_id = $1",
              [invite.interviewId],
            )
          ).rowCount,
        ).toBe(0);
        socket.terminate();
        await closed;
      } finally {
        pause.release();
        await app.close();
        pause.spy.mockRestore();
      }
    },
  );

  it("honors a terminal callback that wins the in-flight setup lock race", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const lock = await pool.connect();
    await lock.query("BEGIN");
    await lock.query(
      "SELECT id FROM handovr_m1.interviews WHERE call_sid = $1 FOR UPDATE",
      [call],
    );
    const model = vi.fn<VoiceModel>();
    const { app, ws } = await application(model);
    const observed = deferred<void>();
    const start = VoiceStore.prototype.start;
    const spy = vi
      .spyOn(VoiceStore.prototype, "start")
      .mockImplementationOnce(async function (this: VoiceStore, ...args) {
        observed.resolve();
        return start.apply(this, args);
      });
    try {
      const callback = sendTerminal(app, call);
      await vi.waitFor(async () => {
        await expect(
          pool.query(
            "SELECT sid FROM handovr_m1.calls WHERE sid = $1 FOR UPDATE NOWAIT",
            [call],
          ),
        ).rejects.toMatchObject({ code: "55P03" });
      });
      const socket = await connect(ws);
      const ended = once(socket, "close");
      socket.send(JSON.stringify(setup(call, sid("VX"), admission.step)));
      await observed.promise;
      speak(socket, "Never an active interview");
      await socketBarrier(socket);
      await lock.query("COMMIT"); // The signed callback held the call lock first.
      expect((await callback).statusCode).toBe(204);
      expect(await ended).toEqual([1008, expect.anything()]);
      expect((await state(call))?.state.status).toBe("interrupted");
      expect(model).not.toHaveBeenCalled();
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
      await app.close();
      spy.mockRestore();
    }
  });

  it("bounds pool checkout and returns the late unused lease without running work", async () => {
    const full = openVoicePool(url!);
    const held = await Promise.all(
      Array.from({ length: 4 }, () => full.connect()),
    );
    const work = vi.fn(async () => 1);
    try {
      const start = performance.now();
      await expect(
        transaction(full, work, { at: start + 120 }),
      ).rejects.toMatchObject({ stage: "acquire" });
      expect(performance.now() - start).toBeLessThan(800);
      expect(work).not.toHaveBeenCalled();
    } finally {
      held.forEach((client) => client.release());
      await full.end();
    }
  });

  it("does not reset total database budget between statements and never reuses an expired active lease", async () => {
    const bounded = openVoicePool(url!);
    const id = randomUUID();
    let firstFinished = false;
    try {
      const start = performance.now();
      await expect(
        transaction(
          bounded,
          async (client) => {
            await client.query("INSERT INTO handovr_m1.jobs (id) VALUES ($1)", [
              id,
            ]);
            await client.query("SELECT pg_sleep(0.18)");
            firstFinished = true;
            await client.query("SELECT pg_sleep(5)");
          },
          { at: start + 480 },
        ),
      ).rejects.toThrow();
      expect(firstFinished).toBe(true);
      expect(performance.now() - start).toBeLessThan(1100);
      await vi.waitFor(() => expect(bounded.totalCount).toBe(0));
      const result = await bounded.query(
        "SELECT 1 FROM handovr_m1.jobs WHERE id = $1",
        [id],
      );
      expect(result.rowCount).toBe(0);
    } finally {
      await bounded.end();
    }
  });

  it("retries a lost withdrawal commit response without creating another privacy revision", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const withdraw = VoiceStore.prototype.withdrawConsent;
    const committed = deferred<Awaited<ReturnType<typeof state>>>();
    const spy = vi
      .spyOn(VoiceStore.prototype, "withdrawConsent")
      .mockImplementationOnce(async function (this: VoiceStore, ...args) {
        await withdraw.apply(this, args);
        committed.resolve(await state(call));
        throw new VoiceCommitUnconfirmed();
      });
    const { app, ws } = await application(vi.fn<VoiceModel>());
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      const end = nextFrame(socket);
      socket.send(JSON.stringify({ type: "dtmf", digit: "9" }));
      expect(await end).toMatchObject({ type: "end" });
      expect(spy).toHaveBeenCalledTimes(2);
      expect(await state(call)).toEqual(await committed.promise);
    } finally {
      await app.close();
      spy.mockRestore();
    }
  });

  it("skips a drain without useful time, preserves committed evidence and still closes the call", async () => {
    const { call, admission, invite } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const model = vi.fn<VoiceModel>().mockResolvedValue(goodResponse);
    const { app, ws } = await application(model);
    const log = vi.spyOn(app.log, "info");
    const originalDeadlines = deadlines.shutdownDeadlines;
    const budget = vi
      .spyOn(deadlines, "shutdownDeadlines")
      .mockImplementationOnce((...args) => ({
        ...originalDeadlines(...args),
        evidence: { at: performance.now() - 1 },
      }));
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      const answer = nextFrame(socket);
      speak(socket, "Committed ahead of closure");
      await answer;
      const pause = pauseEvidence();
      try {
        speak(socket, "Uncommitted in flight");
        await pause.entered;
        speak(socket, "Queued at shutdown");
        await socketBarrier(socket);
        socket.terminate();
        await vi.waitFor(() =>
          expect(log).toHaveBeenCalledWith(
            expect.objectContaining({ event: "voice_input_closed" }),
          ),
        );
        pause.release();
        await vi.waitFor(async () =>
          expect((await state(call))?.state.status).toBe("interrupted"),
        );
        expect(pause.spy).toHaveBeenCalledTimes(1);
        expect(log).toHaveBeenCalledWith(
          expect.objectContaining({
            event: "voice_evidence_drain_incomplete",
            confirmed: 0,
          }),
        );
        const turns = await pool.query(
          "SELECT body FROM handovr_m1.turns WHERE interview_id = $1 AND role = 'user'",
          [invite.interviewId],
        );
        expect(turns.rows).toEqual([{ body: "Committed ahead of closure" }]);
      } finally {
        pause.release();
        pause.spy.mockRestore();
      }
    } finally {
      await app.close();
      budget.mockRestore();
    }
  });

  it("does not run setup queued before withdrawal in the same WebSocket read", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const { app, ws } = await application(vi.fn<VoiceModel>());
    const start = vi.spyOn(VoiceStore.prototype, "start");
    try {
      const socket = new WebSocket(ws, {
        headers: {
          "x-twilio-signature": signature(canonicalStreamUrl(origin)),
        },
      });
      const transport = deferred<import("node:net").Socket>();
      socket.once("upgrade", (response) => transport.resolve(response.socket));
      await once(socket, "open");
      const stream = await transport.promise;
      const closed = once(socket, "close");
      // One loopback write delivers both frames before the queued Promise handler starts.
      stream.cork();
      socket.send(JSON.stringify(setup(call, sid("VX"), admission.step)));
      socket.send(JSON.stringify({ type: "dtmf", digit: "9" }));
      stream.uncork();
      expect(await closed).toEqual([1008, expect.anything()]);
      expect(start).not.toHaveBeenCalled();
      expect((await state(call))?.state).toMatchObject({
        status: "awaiting_consent",
        consentStatus: "granted",
      });
    } finally {
      await app.close();
      start.mockRestore();
    }
  });

  it("fences compensation by the exact persisted activation attempt", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const session = await repository.start(
      call,
      sid("VX"),
      admission.step,
      () => 30,
    );
    if (!session) throw new Error("Expected an established session");
    const mismatched = { ...session, traceId: randomUUID() };
    expect(await otherInstance.withdrawConsent(mismatched, 9)).toBe(false);
    expect(
      await otherInstance.end(call, "interrupted", "interruption", mismatched),
    ).toBe(false);
    expect(await repository.isLive(session)).toBe(true);
    expect(
      await repository.end(call, "interrupted", "interruption", session),
    ).toBe(true);
    expect(
      await otherInstance.end(call, "interrupted", "interruption", session),
    ).toBe(true);
  });

  it("starts no privacy write and sends no provider end command after shutdown time is exhausted", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const { app, ws } = await application(vi.fn<VoiceModel>());
    const log = vi.spyOn(app.log, "info");
    const cutoff = { at: performance.now() - 1 };
    const budget = vi
      .spyOn(deadlines, "shutdownDeadlines")
      .mockReturnValueOnce({
        evidence: cutoff,
        terminal: cutoff,
        transport: cutoff,
      });
    const withdraw = vi.spyOn(VoiceStore.prototype, "withdrawConsent");
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      const frames: string[] = [];
      socket.on("message", (frame) => frames.push(String(frame)));
      const closed = once(socket, "close");
      socket.send(JSON.stringify({ type: "dtmf", digit: "9" }));
      await closed;
      // The transport cutoff may close the socket before the async finalizer logs its outcome.
      await vi.waitFor(() =>
        expect(log).toHaveBeenCalledWith(
          expect.objectContaining({ event: "voice_withdrawal_unconfirmed" }),
        ),
      );
      expect(frames).toEqual([]);
      expect(withdraw).not.toHaveBeenCalled();
      expect((await sendTerminal(app, call)).statusCode).toBe(204);
      expect((await state(call))?.state.status).toBe("completed");
    } finally {
      await app.close();
      withdraw.mockRestore();
      budget.mockRestore();
    }
  });

  it("closes an unexpected disconnect, and the dispatch endpoint requires its bearer secret", async () => {
    const { call, admission } = await inviteAndAdmit();
    await repository.consent(call, admission.step, true);
    const { app, ws } = await application(vi.fn<VoiceModel>());
    try {
      const socket = await verifiedSetup(ws, call, admission.step);
      socket.terminate();
      await vi.waitFor(async () =>
        expect((await state(call))?.state.status).toBe("interrupted"),
      );
      const unauthorized = await app.inject(dispatchPath);
      expect(unauthorized.statusCode).toBe(401);
      expect(unauthorized.headers["cache-control"]).toContain("no-store");
      const id = await enqueueDemoJob(pool);
      const headers = { authorization: "Bearer " + config.CRON_SECRET };
      expect((await app.inject({ url: dispatchPath, headers })).json()).toEqual(
        { completed: true },
      );
      await delay(5);
      expect(
        (
          await pool.query(
            "SELECT completed_at FROM handovr_m1.jobs WHERE id = $1",
            [id],
          )
        ).rows[0]?.completed_at,
      ).toBeInstanceOf(Date);
      expect((await app.inject({ url: dispatchPath, headers })).json()).toEqual(
        { completed: false },
      );
    } finally {
      await app.close();
    }
  });
});
