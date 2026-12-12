import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { comparisonFixtureRevision } from "../src/discovery/diagnostic-comparison.ts";
import { releaseModelPilot } from "../src/discovery/release-model-pilot.ts";
import {
  pilotWorkloads,
  prepareReleaseModelPilot,
} from "./release-model-pilot-fixtures.mjs";
import { countLocalTokens } from "./discovery-tokenizer.mjs";

const [option, evidencePath, ...extra] = process.argv.slice(2);
assert.ok(
  option === undefined ||
    (option === "--token-evidence" && evidencePath && !extra.length),
  "Usage: release-model-pilot.mjs [--token-evidence PATH]",
);
let sourceSha = null;
try {
  const gitOptions = {
    cwd: fileURLToPath(new URL("../../../", import.meta.url)),
    encoding: "utf8",
    timeout: 1500,
    stdio: ["ignore", "pipe", "ignore"],
  };
  const changes = execFileSync("git", ["status", "--porcelain"], gitOptions);
  if (!changes.length) {
    sourceSha = execFileSync("git", ["rev-parse", "HEAD"], gitOptions).trim();
  }
} catch {
  // A copied tree can still build the envelopes without claiming a source pin.
}

const tokenCount = z
  .object({
    requestSha256: z.string().regex(/^[a-f0-9]{64}$/u),
    inputTokens: z.number().int().safe().positive(),
  })
  .strict();
const evidence = evidencePath
  ? z
      .object({ discovery: tokenCount, artifact: tokenCount })
      .strict()
      .parse(JSON.parse(readFileSync(evidencePath, "utf8")))
  : null;

const prepared = await prepareReleaseModelPilot();
const localTokens = countLocalTokens(
  pilotWorkloads.map((workload) => prepared[workload].body),
);
const slots = pilotWorkloads.map((workload, index) => {
  const slot = releaseModelPilot[workload];
  const {
    body,
    profile,
    promptVersion,
    requestSha256,
    standardMaximumMicroUsd,
  } = prepared[workload];
  const supplied = evidence?.[workload];
  if (supplied) {
    assert.equal(
      supplied.requestSha256,
      requestSha256,
      "Input count belongs to a different request.",
    );
    assert.ok(
      supplied.inputTokens <= slot.inputTokenLimit,
      "Input count exceeds the pilot ceiling.",
    );
  }
  return {
    workload,
    ...slot,
    model: profile.modelId,
    promptVersion,
    requestSha256,
    requestBytes: Buffer.byteLength(body),
    localSerializedEstimate: localTokens?.counts[index] ?? null,
    suppliedInputTokens: supplied?.inputTokens ?? null,
    standardMaximumMicroUsd,
    maximumRequests: 1,
    retries: 0,
  };
});
console.log(
  JSON.stringify(
    {
      kind: "offline_release_model_pilot",
      sourceSha,
      providerRequests: 0,
      pilotCapMicroUsd: releaseModelPilot.maximumMicroUsd,
      discoveryFixture: {
        scenario: "complete-process",
        turn: 1,
        revision: comparisonFixtureRevision,
      },
      artifactFixture: {
        scenario: "complete-process",
        rubric: "artifact-rubric-v2",
      },
      // Local serialization estimates do not count provider framing. Supplied
      // counts still need independent evidence review before any future admission.
      tokenCountStatus: evidence
        ? "supplied_counts_match_envelopes"
        : "verified_counts_required",
      slots,
    },
    null,
    2,
  ),
);
