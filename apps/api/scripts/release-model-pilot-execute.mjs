import { execFileSync } from "node:child_process";
import { hostname, userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import { qualityRecordStorage } from "./discovery-quality-storage.mjs";
import { runReleasePilotSlot } from "./release-model-pilot-run.mjs";
import { releasePilotAuthority } from "./release-model-pilot-authority.mjs";

const base = "71f515c67637e8f15e34f6c5fb80d18ad911860c";

function git(...args) {
  return execFileSync("git", ["--no-replace-objects", ...args], {
    cwd: fileURLToPath(new URL("../../../", import.meta.url)),
    env: Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !/^GIT_/iu.test(key)),
    ),
    encoding: "utf8",
    timeout: 3000,
    stdio: ["ignore", "pipe", "ignore"],
  });
}

function readCleanSource() {
  const head = git("rev-parse", "HEAD").trim();
  if (
    git("status", "--porcelain=v1", "--untracked-files=all") ||
    head !== git("rev-parse", "--verify", "refs/remotes/origin/main").trim()
  )
    throw new Error(
      "Pilot requires a clean checkout of the reviewed origin/main commit.",
    );
  git("merge-base", "--is-ancestor", base, head);
  return head;
}

try {
  const [mode, workload, ...extra] = process.argv.slice(2);
  if (
    mode !== "--execute" ||
    !["discovery", "artifact"].includes(workload) ||
    extra.length
  )
    throw new Error("Use --execute with exactly one release pilot slot.");
  if (process.env.CI || process.env.GITHUB_ACTIONS || process.env.VERCEL)
    throw new Error(
      "Pilot execution requires the designated local operator outside CI and hosting.",
    );
  const operator = userInfo();
  const abort = new AbortController();
  for (const event of ["SIGINT", "SIGTERM"])
    process.once(event, () => abort.abort());
  const result = await runReleasePilotSlot(
    {
      workload,
      apiKey: process.env.HANDOVR_RELEASE_PILOT_OPENAI_API_KEY,
      signal: abort.signal,
    },
    {
      send: globalThis.fetch,
      authority: releasePilotAuthority({
        token: process.env.HANDOVR_RELEASE_PILOT_GITHUB_TOKEN,
        send: globalThis.fetch,
      }),
      records: qualityRecordStorage({ root: operator.homedir }),
      readCleanSource,
      operator: operator.username,
      host: hostname(),
    },
  );
  console.log(JSON.stringify(result));
  process.exitCode = result.exitCode;
} catch {
  console.error(
    "Pilot stopped. Check the exact source, restricted evidence, and consumed-slot records.",
  );
  process.exitCode = 1;
}
