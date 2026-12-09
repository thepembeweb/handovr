import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import twilio from "twilio";
import { WebSocket } from "ws";

const origin = "https://fixture.example";
const durableUrl = process.env.M3_PACKAGED_DATABASE_URL;
if (durableUrl) {
  const target = new URL(durableUrl);
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(target.hostname));
  assert.match(target.pathname, /^\/handovr_m1_m3_\w+$/);
}
let modelCalls = 0;
const actualFetch = globalThis.fetch;
if (durableUrl) {
  globalThis.fetch = async (url, init) => {
    if (new URL(url).hostname === "127.0.0.1") return actualFetch(url, init);
    assert.equal(url, "https://api.openai.com/v1/responses");
    modelCalls++;
    const request = JSON.parse(init.body);
    const { currentTurn } = JSON.parse(request.input[0].content);
    const proposal = {
      newClaims: [
        {
          proposalRef: "proposal:fixture",
          type: "fact",
          statement: "Finance reviews each submission.",
          sourceTurnIds: [currentTurn.id],
          confidence: 0.8,
          uncertainty: null,
        },
      ],
      confirmedClaimIds: [],
      potentialContradictions: [],
      newGaps: [],
      resolvedGaps: [],
      coverageUpdates: [
        {
          dimensionId: "controls",
          state: "addressed",
          evidenceTurnIds: [currentTurn.id],
          reason: null,
        },
      ],
      callerIntent: null,
      proposedNextAction: "continue",
      spokenResponse: "What usually starts this process?",
    };
    return Response.json({
      status: "completed",
      output: [
        {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: JSON.stringify(proposal) }],
        },
      ],
    });
  };
}
const fixture = {
  VERCEL: "0",
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
  VOICE_ENABLED: "true",
  DATABASE_URL: durableUrl ?? "postgresql://127.0.0.1/handovr_m1",
  VOICE_DISCOVERY_MODE: durableUrl ? "durable" : "m1",
  PUBLIC_BASE_URL: origin,
  TWILIO_ACCOUNT_SID: "AC" + "0".repeat(32),
  TWILIO_AUTH_TOKEN: "synthetic-signing-fixture",
  TWILIO_PHONE_NUMBER: "+15550101234",
  OPENAI_API_KEY: "synthetic-unreachable",
  INVITATION_VERIFIER_SECRET: "synthetic-invitation-fixture-".repeat(3),
  CRON_SECRET: "synthetic-dispatch-fixture-".repeat(3),
  VOICE_RUNTIME_MAX_SECONDS: "300",
};
Object.assign(process.env, fixture);
const root = new URL("../../../.vercel/output/functions/api/", import.meta.url);
const { default: server } = await import(
  new URL("voice/stream.func/index.mjs", root)
);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const port = server.address().port;
const target = "/api/voice/stream";
try {
  const health = await fetch("http://127.0.0.1:" + port + "/api/health");
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, "ok");

  const dispatch = await fetch(
    "http://127.0.0.1:" + port + "/api/internal/voice-dispatch",
  );
  assert.equal(dispatch.status, 401);
  assert.match(dispatch.headers.get("cache-control"), /no-store/);
  assert.equal(dispatch.headers.get("vercel-cdn-cache-control"), "no-store");
  await dispatch.arrayBuffer();

  const url = "ws://127.0.0.1:" + port + target;
  await assert.rejects(once(new WebSocket(url), "open"), /403/);
  const signature = twilio.getExpectedTwilioSignature(
    fixture.TWILIO_AUTH_TOKEN,
    "wss://fixture.example" + target,
    {},
  );
  const socket = new WebSocket(url, {
    headers: { "x-twilio-signature": signature },
  });
  await once(socket, "open");
  const closed = once(socket, "close");
  socket.send("{}");
  const [code] = await closed;
  assert.equal(code, 1008);
  if (durableUrl) await durableInterview(url, signature);
  console.log(
    durableUrl
      ? "Vercel bundle passes durable discovery smoke with local PostgreSQL and scripted analysis."
      : "Vercel bundle passes local Node HTTP and signed WebSocket smoke tests.",
  );
} finally {
  globalThis.fetch = actualFetch;
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

async function durableInterview(url, signature) {
  const { VoiceStore } = await import("../src/voice/store.ts");
  const { openVoicePool } = await import("../src/voice/postgres.ts");
  const pool = openVoicePool(durableUrl);
  const store = new VoiceStore(
    pool,
    fixture.INVITATION_VERIFIER_SECRET,
    5,
    true,
  );
  let socket;
  try {
    const invite = await store.createSyntheticInterview(120, 900, 1800);
    const callSid = "CA" + randomBytes(16).toString("hex");
    const initial = await store.inbound(callSid);
    assert.equal(initial.kind, "initial");
    const admitted = await store.admit(callSid, initial.step, invite.code);
    assert.equal(admitted.kind, "consent");
    assert.equal(
      (await store.consent(callSid, admitted.step, true)).kind,
      "connect",
    );
    socket = new WebSocket(url, {
      headers: { "x-twilio-signature": signature },
    });
    const next = async () =>
      JSON.parse(
        String(
          (
            await once(socket, "message", { signal: AbortSignal.timeout(6000) })
          )[0],
        ),
      );
    const send = (type, payload) =>
      socket.send(JSON.stringify({ type, ...payload }));
    await once(socket, "open", { signal: AbortSignal.timeout(6000) });
    const opening = next();
    send("setup", {
      callSid,
      accountSid: fixture.TWILIO_ACCOUNT_SID,
      sessionId: "VX" + randomBytes(16).toString("hex"),
      direction: "inbound",
      customParameters: { binding: admitted.step },
    });
    assert.equal((await opening).type, "text");
    const response = next();
    send("prompt", {
      voicePrompt: "Finance reviews each submission.",
      last: true,
      lang: "en-US",
    });
    assert.equal((await response).token, "What happens next in the process?");
    const closing = next();
    send("prompt", {
      voicePrompt: "Please stop the interview.",
      last: true,
      lang: "en-US",
    });
    assert.equal((await closing).token, "Understood. Thank you for your time.");
    assert.equal((await next()).type, "end");
    assert.equal(modelCalls, 1);
    const scope = [invite.projectId, invite.interviewId];
    const claims = await pool.query(
      "SELECT 1 FROM handovr_m1.claims WHERE project_id=$1 AND interview_id=$2",
      scope,
    );
    const jobs = await pool.query(
      "SELECT 1 FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2",
      scope,
    );
    assert.equal(claims.rowCount, 1);
    assert.equal(jobs.rowCount, 1);
  } finally {
    socket?.terminate();
    await pool.end();
  }
}
