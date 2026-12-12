import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  estimateOpenAiMicroUsd,
  resolveOpenAiProfile,
} from "@handovr/contracts";
import { discoveryPromptVersion } from "@handovr/discovery/runtime";
import { z } from "zod";
import { artifactRequestBody } from "../src/discovery/artifact-model-adapter.ts";
import {
  artifactPromptVersion,
  buildArtifactContext,
} from "../src/discovery/artifact-context.ts";
import { comparisonFixtureRevision } from "../src/discovery/diagnostic-comparison.ts";
import { discoveryRequestBody } from "../src/discovery/model-adapter.ts";
import { releaseModelPilot } from "../src/discovery/release-model-pilot.ts";
import { artifactFixture } from "../tests/artifact-evaluation.ts";
import { prepareComparisonFixture } from "./discovery-evaluation.mjs";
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

const { context: discovery } = await prepareComparisonFixture({
  prompt: "control",
  scenario: "complete-process",
  turn: 1,
});
const artifact = buildArtifactContext(artifactFixture("complete-process"));
assert.ok(artifact.ok, "Expected scoped synthetic artifact context.");

const discoveryBody = discoveryRequestBody(
  discovery,
  releaseModelPilot.discovery.profileId,
);
const artifactBody = artifactRequestBody(
  artifact.value,
  resolveOpenAiProfile("artifact", releaseModelPilot.artifact.profileId),
);
const localTokens = countLocalTokens([discoveryBody, artifactBody]);

const slots = [
  ["discovery", discoveryBody, discoveryPromptVersion],
  ["artifact", artifactBody, artifactPromptVersion],
].map(([workload, body, promptVersion], index) => {
  const slot = releaseModelPilot[workload];
  const request = JSON.parse(body);
  const profile = resolveOpenAiProfile(workload, slot.profileId);
  assert.equal(request.model, profile.modelId);
  assert.equal(request.service_tier, "default");
  assert.equal(request.reasoning.effort, "none");
  assert.equal(request.max_output_tokens, slot.outputTokenLimit);
  assert.equal(request.store, false);
  assert.deepEqual(request.tools, []);
  assert.equal(request.text.format.strict, true);
  assert.equal(request.stream, undefined);
  assert.deepEqual(
    request.prompt_cache_options,
    workload === "artifact" ? { mode: "explicit" } : undefined,
  );
  assert.equal(body.includes("prompt_cache_breakpoint"), false);

  const requestSha256 = createHash("sha256").update(body).digest("hex");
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
  const standardMaximumMicroUsd = estimateOpenAiMicroUsd(
    profile.modelId,
    slot.inputTokenLimit,
    slot.outputTokenLimit,
  );
  assert.ok(standardMaximumMicroUsd <= slot.reserveMicroUsd);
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
assert.equal(
  slots.reduce((sum, slot) => sum + slot.reserveMicroUsd, 0),
  releaseModelPilot.maximumMicroUsd,
);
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
