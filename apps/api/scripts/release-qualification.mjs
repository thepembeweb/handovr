import { stageArtifactQualification } from "./release-qualification-fixture.mjs";
import { execFileSync } from "node:child_process";
import { hostname, userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import { qualityRecordStorage } from "./discovery-quality-storage.mjs";
import { releaseQualificationAuthority } from "./release-model-pilot-authority.mjs";
import {
  prepareQualification,
  qualificationWorkload,
  qualificationSigningPolicy,
} from "./release-qualification-approval.mjs";
import { localArtifactQualification } from "./release-qualification-artifact.mjs";
import { runQualification } from "./release-qualification-run.mjs";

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
      "Qualification requires the clean, reviewed origin/main commit.",
    );
  git(
    "merge-base",
    "--is-ancestor",
    "ea794d0fcde2c8ab34c09c61e561a1f7669d9189",
    head,
  );
  return head;
}

try {
  const [mode, selection, ...extra] = process.argv.slice(2);
  const workload = qualificationWorkload.parse(selection);
  if (extra.length || !["--plan", "--execute", "--stage"].includes(mode))
    throw new Error(
      "Select --plan or --execute with m1 or m2, or --stage m2 for the local fixture.",
    );
  if (mode === "--plan") {
    const slot = await prepareQualification(workload);
    console.log(
      JSON.stringify({
        workload,
        model: slot.profile.modelId,
        profile: slot.profile.id,
        requestSha256: slot.requestSha256,
        exactInputTokens: slot.exactInputTokens,
        inputTokenLimit: slot.inputTokenLimit,
        outputTokenLimit: slot.outputTokenLimit,
        maximumUsd: slot.maximumUsd,
        gitClaimRef: slot.ref,
        approvalId: slot.approvalId,
        maxAttempts: 1,
        retries: 0,
      }),
    );
  } else if (mode === "--stage") {
    if (workload !== "m2")
      throw new Error("Only M2 uses the disposable database.");
    console.log(
      JSON.stringify(
        await stageArtifactQualification(
          process.env.HANDOVR_LA02_ARTIFACT_DATABASE_URL,
        ),
      ),
    );
  } else {
    if (process.env.CI || process.env.GITHUB_ACTIONS || process.env.VERCEL)
      throw new Error("Qualification requires the designated local operator.");
    const operator = userInfo();
    const stop = new AbortController();
    for (const event of ["SIGINT", "SIGTERM"])
      process.once(event, () => stop.abort());
    const artifactWorker =
      workload === "m2"
        ? localArtifactQualification(
            process.env.HANDOVR_LA02_ARTIFACT_DATABASE_URL,
          )
        : undefined;
    const result = await runQualification(
      {
        workload,
        apiKey: process.env.HANDOVR_LA02_OPENAI_API_KEY,
        signal: stop.signal,
      },
      {
        send: globalThis.fetch,
        readCleanSource,
        operator: operator.username,
        host: hostname(),
        authority: releaseQualificationAuthority({
          token: process.env.HANDOVR_LA02_GITHUB_TOKEN,
          send: globalThis.fetch,
        }),
        records: qualityRecordStorage({ root: operator.homedir }),
        artifactWorker,
        signingPolicy: qualificationSigningPolicy,
      },
    );
    console.log(JSON.stringify(result));
    if (result.status !== "awaiting_independent_adjudication")
      process.exitCode = 1;
  }
} catch {
  console.error(
    "Qualification stopped. Review the restricted authorization and shared attempt state.",
  );
  process.exitCode = 1;
}
