import { build } from "esbuild";
import {
  packagedVoiceRuntimeSeconds,
  generationDispatchPath,
  generationFunctionDurationSeconds,
} from "../src/voice/settings.ts";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const out = join(root, ".vercel", "output");
const {
  outputFiles: [bundle],
} = await build({
  absWorkingDir: root,
  entryPoints: ["apps/api/src/vercel.ts"],
  bundle: true,
  write: false,
  platform: "node",
  target: "node22",
  format: "esm",
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});
await cp(join(root, "apps/web/dist"), join(out, "static"), { recursive: true });
const endpoints = [
  "api/health",
  "api/v1/info",
  "api/studio",
  "api/internal/voice-dispatch",
  generationDispatchPath.slice(1),
  ...["inbound", "admission", "consent", "status", "end", "stream"].map(
    (path) => "api/voice/" + path,
  ),
];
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
    routes: [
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
