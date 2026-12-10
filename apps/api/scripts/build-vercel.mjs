import assert from "node:assert/strict";
import { build } from "esbuild";
import {
  packagedVoiceRuntimeSeconds,
  generationDispatchPath,
  generationFunctionDurationSeconds,
} from "../src/voice/settings.ts";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const mode = process.argv.slice(2);
const voiceOnly = mode[0] === "--voice-only";
assert.ok(
  mode.length === 0 || (voiceOnly && mode.length === 1),
  "Unknown package option",
);
const out = join(root, ".vercel", voiceOnly ? "voice-only-output" : "output");
const voiceOnlyGuard = voiceOnly
  ? 'if (process.env.STUDIO_ENABLED !== "false" || process.env.VOICE_DISCOVERY_MODE !== "durable" || process.env.VOICE_MAX_MODEL_REQUESTS !== "5" || process.env.DEPLOYMENT_SESSION_MAX_SECONDS !== "160") throw new Error("Invalid controlled-run voice settings");'
  : "";

const {
  outputFiles: [bundle],
  metafile,
} = await build({
  absWorkingDir: root,
  entryPoints: ["apps/api/src/vercel.ts"],
  bundle: true,
  write: false,
  metafile: true,
  platform: "node",
  target: "node22",
  format: "esm",
  banner: {
    js:
      "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);\n" +
      voiceOnlyGuard,
  },
});
for (const path of Object.keys(metafile.inputs)) {
  assert.doesNotMatch(
    path.replaceAll("\\", "/"),
    /(?:^|\/)(?:discovery\/diagnostic(?:-sse|-stream|-comparison)?\.ts|scripts\/discovery-(?:envelope|compaction|evaluation|tokenizer|quality-storage)\.mjs|tests\/evaluation\/|evaluations\/fixtures\/)/u,
    "Operator diagnostics and offline fixtures belong outside Vercel bundles",
  );
}
const voice = [
  "inbound",
  "admission",
  "consent",
  "status",
  "end",
  "stream",
].map((path) => "api/voice/" + path);
const endpoints = voiceOnly
  ? voice
  : [
      "api/health",
      "api/v1/info",
      "api/studio",
      "api/internal/voice-dispatch",
      generationDispatchPath.slice(1),
      ...voice,
    ];
if (!voiceOnly) {
  const staticOutput = join(out, "static");
  await rm(join(staticOutput, "tsconfig.tsbuildinfo"), { force: true });
  await cp(join(root, "apps/web/dist"), staticOutput, {
    recursive: true,
    filter: (source) => !source.endsWith(".tsbuildinfo"),
  });
}
for (const path of endpoints) {
  const folder = join(out, "functions", path + ".func");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "index.mjs"), bundle.contents);
  await writeFile(
    join(folder, ".vc-config.json"),
    JSON.stringify({
      runtime: "nodejs22.x",
      handler: "index.mjs",
      launcherType: "Nodejs",
      maxDuration: path.endsWith("/stream")
        ? packagedVoiceRuntimeSeconds
        : "/" + path === generationDispatchPath
          ? generationFunctionDurationSeconds
          : 15,
      regions: [process.env.M1_VERCEL_REGION || "iad1"],
    }),
  );
}
await writeFile(
  join(out, "config.json"),
  JSON.stringify({
    version: 3,
    routes: voiceOnly
      ? [
          ...voice.map((path) => ({
            src: "^/" + path + "$",
            dest: "/" + path,
            methods: [path.endsWith("/stream") ? "GET" : "POST"],
          })),
          { src: "^/.*$", status: 404 },
        ]
      : [
          {
            src: "^/(?:|index\\.html|(?:login|dashboard|projects|interviews|artifacts|review|trace)(?:/.*)?)$",
            continue: true,
            headers: {
              "content-security-policy":
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'",
              "referrer-policy": "no-referrer",
              "x-content-type-options": "nosniff",
            },
          },
          { src: "/health", dest: "/api/health" },
          {
            src: "^(/api/(?:auth|dashboard|projects|interviews|claims|artifacts)(?:/.*)?)$",
            dest: "/api/studio?__studio_route=$1",
          },
          { handle: "filesystem" },
          {
            src: "^/(?:login|dashboard|projects|interviews|artifacts|review|trace)(?:/.*)?$",
            dest: "/index.html",
            methods: ["GET", "HEAD"],
          },
        ],
  }),
);
