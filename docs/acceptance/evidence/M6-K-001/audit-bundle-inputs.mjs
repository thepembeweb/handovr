import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const web = join(root, "apps/web");
const api = join(root, "apps/api");
const browserRequire = createRequire(join(web, "package.json"));
const serverRequire = createRequire(join(api, "package.json"));
const { build: viteBuild } = await import(
  pathToFileURL(
    join(browserRequire.resolve("vite/package.json"), "../dist/node/index.js"),
  )
);
const { build: esbuild } = serverRequire("esbuild");
const packages = new Map();
const assets = [];
const virtualBrowserModules = new Set();

function hash(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function include(filename, distribution) {
  const path = filename.replaceAll("\\", "/");
  const packagePath = path.match(
    /(?:^|\/)node_modules\/\.pnpm\/[^/]+\/node_modules\/(@[^/]+\/[^/]+|[^/]+)/u,
  )?.[0];
  if (!packagePath) return;
  const directory = join(
    root,
    packagePath.slice(packagePath.indexOf("node_modules")),
  );
  const { name, version, license } = JSON.parse(
    readFileSync(join(directory, "package.json"), "utf8"),
  );
  const key = `${name}@${version}`;
  if (!packages.has(key)) {
    const notices = readdirSync(directory)
      .filter(
        (name) =>
          /^(?:licen[cs]e|copying|notice|third[-_ ]party|copyright)(?:[._-]|$)/iu.test(
            name,
          ) && statSync(join(directory, name)).isFile(),
      )
      .map((name) => ({
        filename: name,
        contents: readFileSync(join(directory, name), "utf8"),
      }));
    packages.set(key, {
      name,
      version,
      license,
      notices,
      distribution: new Set(),
    });
  }
  packages.get(key).distribution.add(distribution);
}

const browser = await viteBuild({
  root: web,
  build: { write: false },
});
assert.ok(!Array.isArray(browser));
const packageRoot = join(root, ".vercel/output");
let foundTailwind = false;
let foundGraphCss = false;
for (const output of browser.output) {
  const bytes = output.type === "chunk" ? output.code : output.source;
  assert.equal(
    hash(bytes),
    hash(readFileSync(join(packageRoot, "static", output.fileName))),
    output.fileName,
  );
  assets.push({ filename: output.fileName, sha256: hash(bytes) });
  if (output.type === "chunk") {
    for (const [file, module] of Object.entries(output.modules)) {
      if (module.renderedLength > 0) {
        include(file, "Browser JS");
        if (file.startsWith("\0")) virtualBrowserModules.add(file);
      }
    }
  } else if (output.fileName.endsWith(".css")) {
    if (/tailwindcss v4\.0\.14 \| MIT License/u.test(String(bytes))) {
      foundTailwind = true;
      include(
        browserRequire.resolve("tailwindcss/package.json"),
        "Browser CSS",
      );
    }
    if (/\.react-flow__edges/u.test(String(bytes))) {
      foundGraphCss = true;
      include(browserRequire.resolve("@xyflow/react"), "Browser CSS");
    }
  }
}
assert.ok(
  foundTailwind && foundGraphCss,
  "Both third-party CSS inputs must be attributed",
);

for (const voiceOnly of [false, true]) {
  const guard = voiceOnly
    ? 'if (process.env.STUDIO_ENABLED !== "false" || process.env.VOICE_DISCOVERY_MODE !== "durable" || process.env.VOICE_MAX_MODEL_REQUESTS !== "5" || process.env.DEPLOYMENT_SESSION_MAX_SECONDS !== "160") throw new Error("Invalid controlled-run voice settings");'
    : "";
  const {
    outputFiles: [bundle],
    metafile,
  } = await esbuild({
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
        guard,
    },
  });
  const functions = join(
    root,
    ".vercel",
    voiceOnly ? "voice-only-output" : "output",
    "functions",
  );
  const entries = readdirSync(functions, { recursive: true }).filter(
    (file) => basename(file) === "index.mjs",
  );
  assert.equal(entries.length, voiceOnly ? 6 : 11);
  for (const file of entries)
    assert.equal(
      hash(bundle.contents),
      hash(readFileSync(join(functions, file))),
      file,
    );
  assets.push({
    filename: voiceOnly ? "Voice-only functions (6)" : "Full functions (11)",
    sha256: hash(bundle.contents),
  });
  for (const [file, input] of Object.entries(
    Object.values(metafile.outputs)[0].inputs,
  )) {
    if (input.bytesInOutput > 0)
      include(file, voiceOnly ? "Voice-only server" : "Full server");
  }
}

const inventory = [...packages.values()].sort(
  (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
);
writeFileSync(
  resolve(process.argv[2]),
  JSON.stringify(
    {
      assets,
      virtualBrowserModules: [...virtualBrowserModules],
      inventory: inventory.map((entry) => ({
        ...entry,
        distribution: [...entry.distribution],
      })),
    },
    null,
    2,
  ) + "\n",
);
console.log(
  JSON.stringify({
    packages: inventory.length,
    missing: inventory
      .filter((entry) => !entry.notices.length)
      .map(({ name, version, license }) => ({ name, version, license })),
    notices: inventory
      .filter((entry) => entry.notices.length > 1)
      .map(({ name, notices }) => [
        name,
        ...notices.map(({ filename }) => filename),
      ]),
  }),
);
