import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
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
let artifactCalls = 0;
const actualFetch = globalThis.fetch;
if (durableUrl) {
  globalThis.fetch = async (url, init) => {
    if (new URL(url).hostname === "127.0.0.1") return actualFetch(url, init);
    assert.equal(url, "https://api.openai.com/v1/responses");
    const request = JSON.parse(init.body);
    assert.equal(request.model, "gpt-4.1-mini-2025-04-14");
    assert.equal(request.reasoning, undefined);
    assert.equal(request.service_tier, undefined);
    assert.equal(request.prompt_cache_options, undefined);
    const context = JSON.parse(request.input[0].content);
    if (request.text.format.name === "knowledge_artifacts") {
      artifactCalls++;
      assert.equal(request.text.format.strict, true);
      assert.equal(request.store, false);
      const claim = context.eligibleClaims[0];
      return Response.json({
        status: "completed",
        model: request.model,
        output: [
          {
            type: "message",
            role: "assistant",
            content: [
              {
                type: "output_text",
                text: JSON.stringify({
                  document: {
                    type: "knowledge_document",
                    sections: [
                      {
                        content: claim.statement,
                        support: "direct",
                        uncertainty: null,
                        sourceClaimIds: [claim.id],
                      },
                    ],
                  },
                  rules: { type: "business_rules", rules: [] },
                  workflow: {
                    type: "process_workflow",
                    nodes: [],
                    edges: [],
                    unknownBranches: [],
                  },
                  graph: { type: "knowledge_graph", nodes: [], edges: [] },
                }),
              },
            ],
          },
        ],
        usage: { input_tokens: 100, output_tokens: 50 },
      });
    }
    modelCalls++;
    const { currentTurn } = context;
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
      model: request.model,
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
  ARTIFACT_GENERATION_ENABLED: durableUrl ? "true" : "false",
  PUBLIC_BASE_URL: origin,
  TWILIO_ACCOUNT_SID: "AC" + "0".repeat(32),
  TWILIO_AUTH_TOKEN: "synthetic-signing-fixture",
  TWILIO_PHONE_NUMBER: "+15550101234",
  OPENAI_API_KEY: "synthetic-unreachable",
  INVITATION_VERIFIER_SECRET: "synthetic-invitation-fixture-".repeat(3),
  CRON_SECRET: "synthetic-dispatch-fixture-".repeat(3),
  VOICE_RUNTIME_MAX_SECONDS: "300",
};
const root = new URL("../../../.vercel/output/functions/api/", import.meta.url);
const streamBundle = await readFile(
  new URL("voice/stream.func/index.mjs", root),
  "utf8",
);
assert.doesNotMatch(
  streamBundle,
  /confirm-owner-approval|authorized_live_provider/,
);
const outputRoot = new URL("../../", root);
const manifest = JSON.parse(
  await readFile(new URL("config.json", outputRoot), "utf8"),
);
const fallback = manifest.routes.find((route) => route.dest === "/index.html");
assert.ok(
  new RegExp(fallback.src).test(
    "/projects/project%3Afixture/interviews/interview%3Afixture/artifacts",
  ),
);
assert.ok(!new RegExp(fallback.src).test("/api/internal/artifact-dispatch"));
assert.ok(!new RegExp(fallback.src).test("/api/voice/stream"));
// Vercel applies the headers before the static filesystem or deep-link rewrite.
for (const path of [
  "/",
  "/index.html",
  "/login",
  "/projects/example/interviews/example/artifacts",
]) {
  const guarded = manifest.routes.find(
    (route) => route.continue && new RegExp(route.src).test(path),
  );
  assert.match(
    guarded?.headers["content-security-policy"] ?? "",
    /(?:^|; )frame-ancestors 'none'(?:;|$)/,
  );
}
const voiceOnlyRoot = new URL("../voice-only-output/", outputRoot);
if (process.argv.includes("--voice-only")) {
  const isolated = JSON.parse(
    await readFile(new URL("config.json", voiceOnlyRoot), "utf8"),
  );
  const endpoints = [
    "admission",
    "consent",
    "end",
    "inbound",
    "status",
    "stream",
  ];
  assert.deepEqual((await readdir(voiceOnlyRoot)).sort(), [
    "config.json",
    "functions",
  ]);
  assert.deepEqual(await readdir(new URL("functions/api/", voiceOnlyRoot)), [
    "voice",
  ]);
  assert.deepEqual(
    (await readdir(new URL("functions/api/voice/", voiceOnlyRoot))).sort(),
    endpoints.map((name) => name + ".func"),
  );
  assert.equal(isolated.routes.length, 7);
  for (const name of endpoints) {
    const path = "/api/voice/" + name;
    const route = isolated.routes.find((item) => item.dest === path);
    assert.deepEqual(route, {
      src: "^" + path + "$",
      dest: path,
      methods: [name === "stream" ? "GET" : "POST"],
    });
    const location = new URL("functions" + path + ".func/", voiceOnlyRoot);
    const settings = JSON.parse(
      await readFile(new URL(".vc-config.json", location), "utf8"),
    );
    assert.equal(settings.maxDuration, name === "stream" ? 300 : 15);
  }
  assert.deepEqual(isolated.routes.at(-1), { src: "^/.*$", status: 404 });
  await assert.rejects(
    import(new URL("functions/api/voice/stream.func/index.mjs", voiceOnlyRoot)),
    /Invalid controlled-run voice settings/,
  );
}
const staticRoot = new URL("static/", outputRoot);
const staticFiles = await readdir(staticRoot, { recursive: true });
assert.ok(staticFiles.includes("index.html"));
assert.ok(staticFiles.every((file) => !file.endsWith(".tsbuildinfo")));
const html = await readFile(new URL("index.html", staticRoot), "utf8");
for (const extension of ["js", "css"]) {
  const asset = [...html.matchAll(/"\/(assets\/[^"?#]+)"/gu)].find((match) =>
    match[1].endsWith("." + extension),
  );
  assert.ok(
    asset,
    "Studio entry point must reference a " + extension + " asset",
  );
  assert.ok(
    staticFiles.map((file) => file.replaceAll("\\", "/")).includes(asset[1]),
  );
}
const assets = new URL("assets/", staticRoot);
for (const file of await readdir(assets)) {
  if (!file.endsWith(".js")) continue;
  assert.doesNotMatch(
    await readFile(new URL(file, assets), "utf8"),
    /INVITATION_VERIFIER_SECRET|TWILIO_AUTH_TOKEN|CRON_SECRET|studio_credentials|synthetic-unreachable/,
  );
}

Object.assign(process.env, {
  VERCEL: "0",
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
  VOICE_ENABLED: "false",
  STUDIO_ENABLED: "false",
});
const { default: baselineServer } = await import(
  new URL("health.func/index.mjs", root)
);
baselineServer.listen(0, "127.0.0.1");
await once(baselineServer, "listening");
try {
  const health = await fetch(
    "http://127.0.0.1:" + baselineServer.address().port + "/api/health",
  );
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, "ok");
} finally {
  await new Promise((resolve, reject) =>
    baselineServer.close((error) => (error ? reject(error) : resolve())),
  );
}
const streamModule = new URL("voice/stream.func/index.mjs", root);
Object.assign(process.env, fixture, {
  VERCEL: "1",
  DATABASE_URL:
    "postgresql://example-pooler.region.neon.tech/fixture?sslmode=verify-full",
  VOICE_DISCOVERY_MODE: "durable",
  ARTIFACT_GENERATION_ENABLED: "true",
});
delete process.env.OPENAI_MODEL;
delete process.env.OPENAI_DISCOVERY_PROFILE;
delete process.env.OPENAI_ARTIFACT_PROFILE;
const smokeFetch = globalThis.fetch;
let unexpectedRequests = 0;
globalThis.fetch = () => {
  unexpectedRequests++;
  throw new Error("Fetch called during offline profile startup check");
};
try {
  for (const [selector, profile, restriction] of [
    [
      "OPENAI_DISCOVERY_PROFILE",
      "openai-5.4-mini-discovery-v1",
      "offline-only",
    ],
    ["OPENAI_ARTIFACT_PROFILE", "openai-6-luna-artifact-v1", "offline-only"],
    [
      "OPENAI_DISCOVERY_PROFILE",
      "openai-6-luna-discovery-v1",
      "evaluation-only",
    ],
    [
      "OPENAI_DISCOVERY_PROFILE",
      "openai-5.4-nano-discovery-v1",
      "evaluation-only",
    ],
  ]) {
    process.env[selector] = profile;
    // Evaluate the bundle anew for each independent configuration.
    const bundle = new URL(streamModule);
    bundle.searchParams.set("offlineProfile", profile);
    await assert.rejects(import(bundle), (error) =>
      error.message.includes(
        "OpenAI profile " + profile + " is " + restriction,
      ),
    );
    delete process.env[selector];
  }
  assert.equal(unexpectedRequests, 0);
  console.log(
    "Vercel production startup rejects all registered evaluation profiles before transport.",
  );
} finally {
  globalThis.fetch = smokeFetch;
}
Object.assign(process.env, fixture, {
  OPENAI_MODEL: "gpt-4.1-mini-2025-04-14",
});
const { default: server } = await import(streamModule);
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
      ? "Vercel bundles pass durable discovery and protected artifact dispatch with local PostgreSQL and scripted Responses."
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
    const relativePath = "internal/artifact-dispatch.func/";
    const settings = (await import("node:fs/promises")).readFile;
    const functionConfig = JSON.parse(
      await settings(new URL(relativePath + ".vc-config.json", root), "utf8"),
    );
    assert.equal(functionConfig.maxDuration, 120);
    const dispatchBundle = await settings(
      new URL(relativePath + "index.mjs", root),
      "utf8",
    );
    assert.doesNotMatch(
      dispatchBundle,
      /\b(?:claimHistoricalFixture|completeHistoricalFixture|HistoricalM3GenerationFixtures)\b/,
    );
    const { default: dispatchServer } = await import(
      new URL(relativePath + "index.mjs", root)
    );
    dispatchServer.listen(0, "127.0.0.1");
    await once(dispatchServer, "listening");
    try {
      const endpoint =
        "http://127.0.0.1:" +
        dispatchServer.address().port +
        "/api/internal/artifact-dispatch";
      const denied = await fetch(endpoint, { method: "POST" });
      assert.equal(denied.status, 401);
      assert.match(denied.headers.get("cache-control"), /no-store/);
      assert.equal((await fetch(endpoint)).status, 405);
      const headers = { authorization: "Bearer " + fixture.CRON_SECRET };
      const dispatched = async () => {
        const response = await fetch(endpoint, { method: "POST", headers });
        assert.equal(response.status, 200);
        assert.equal(
          response.headers.get("vercel-cdn-cache-control"),
          "no-store",
        );
        return (await response.json()).status;
      };
      const deadline = Date.now() + 8_000;
      let status = await dispatched();
      while (status === "idle" && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        status = await dispatched();
      }
      assert.equal(status, "succeeded");
      const persisted = await pool.query(
        `SELECT a.kind, a.version, j.status
        FROM handovr_m1.artifacts a JOIN handovr_m1.generation_jobs j ON j.id=a.job_id
        WHERE a.project_id=$1 AND a.interview_id=$2 ORDER BY a.kind`,
        scope,
      );
      assert.equal(persisted.rowCount, 6);
      assert.ok(
        persisted.rows.every(
          (row) => row.version === 1 && row.status === "succeeded",
        ),
      );
      assert.equal(artifactCalls, 1);
      assert.equal(await dispatched(), "idle");
    } finally {
      await new Promise((resolve, reject) =>
        dispatchServer.close((error) => (error ? reject(error) : resolve())),
      );
    }
  } finally {
    socket?.terminate();
    await pool.end();
  }
}

if (durableUrl) {
  const { openVoicePool } = await import("../src/voice/postgres.ts");
  const { provisionManager } = await import("../src/studio/auth.ts");
  const local = openVoicePool(durableUrl);
  const credentials = {
    username: "packaged-manager",
    password: randomBytes(24).toString("base64url"),
  };
  try {
    await provisionManager(local, credentials.username, credentials.password);
  } finally {
    await local.end();
  }
  const studioOrigin = "https://studio.fixture.example";
  Object.assign(process.env, {
    NODE_ENV: "test",
    VERCEL: "0",
    VOICE_ENABLED: "false",
    STUDIO_ENABLED: "true",
    STUDIO_ORIGIN: studioOrigin,
    DATABASE_URL: durableUrl,
  });
  const { default: studioServer } = await import(
    new URL("studio.func/index.mjs", root)
  );
  studioServer.listen(0, "127.0.0.1");
  await once(studioServer, "listening");
  try {
    const base = "http://127.0.0.1:" + studioServer.address().port;
    const path = (original) =>
      base + "/api/studio?__studio_route=" + encodeURIComponent(original);
    const protectedResult = await fetch(path("/api/projects"));
    assert.equal(protectedResult.status, 401);
    assert.match(protectedResult.headers.get("cache-control"), /no-store/);
    const rejected = await fetch(
      path("/api/projects/../internal/artifact-dispatch"),
      { method: "POST" },
    );
    assert.equal(rejected.status, 404);
    const signedIn = await fetch(path("/api/auth/login"), {
      method: "POST",
      headers: { origin: studioOrigin, "content-type": "application/json" },
      body: JSON.stringify(credentials),
    });
    assert.equal(signedIn.status, 200);
    const cookie = signedIn.headers.get("set-cookie");
    assert.match(cookie, /^__Host-handovr-studio=/);
    assert.match(cookie, /HttpOnly; SameSite=Strict; Max-Age=28800; Secure/);
    const summary = await fetch(path("/api/dashboard"), {
      headers: { cookie: cookie.split(";")[0] },
    });
    assert.equal(summary.status, 200);
    assert.equal((await summary.json()).projects, 0);
  } finally {
    await new Promise((resolve, reject) =>
      studioServer.close((error) => (error ? reject(error) : resolve())),
    );
  }
}
