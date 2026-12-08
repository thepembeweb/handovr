import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { buildApp } from "../src/app.js";
import {
  claimDemoJob,
  completeDemoJob,
  enqueueDemoJob,
  dispatchPath,
} from "../src/voice/jobs.js";
import type { ModelResult, VoiceModel } from "../src/voice/model.js";
import { migrateVoice } from "../src/voice/operators.js";
import { openVoicePool, transaction } from "../src/voice/postgres.js";
import { canonicalStreamUrl } from "../src/voice/protocol.js";
import { streamPath } from "../src/voice/settings.js";
import { VoiceStore } from "../src/voice/store.js";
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

  async function inviteAndAdmit(store = repository) {
    const invite = await store.createSyntheticInterview(
      1800,
      defaultDuration,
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
      await pool.query("SELECT version FROM handovr_m1.migrations"),
    ).toMatchObject({ rows: [{ version: 1 }] });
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
    expect(await otherInstance.consent(call, admission.step, false)).toEqual(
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
    await otherInstance.end(
      call,
      "cancelled",
      "cancelled",
      session,
      undefined,
      true,
    );
    expect(await repository.isLive(session)).toBeUndefined();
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

  async function application(model: VoiceModel, cap = 30) {
    const app = await buildApp(
      {
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        voice: {
          ...config,
          DATABASE_URL: url!,
          DEPLOYMENT_SESSION_MAX_SECONDS: cap,
        },
      },
      model,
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
      expect((await app.inject(dispatchPath)).statusCode).toBe(401);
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
