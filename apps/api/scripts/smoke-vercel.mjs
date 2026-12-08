import assert from "node:assert/strict";
import { once } from "node:events";
import twilio from "twilio";
import { WebSocket } from "ws";

const origin = "https://fixture.example";
const fixture = {
  VERCEL: "0",
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
  VOICE_ENABLED: "true",
  DATABASE_URL: "postgresql://127.0.0.1/handovr_m1",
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
  console.log(
    "Vercel bundle passes local Node HTTP and signed WebSocket smoke tests.",
  );
} finally {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}
