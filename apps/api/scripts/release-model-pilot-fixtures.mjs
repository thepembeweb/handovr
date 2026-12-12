import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  estimateOpenAiMicroUsd,
  resolveOpenAiProfile,
} from "@handovr/contracts";
import { discoveryPromptVersion } from "@handovr/discovery/runtime";
import { artifactRequestBody } from "../src/discovery/artifact-model-adapter.ts";
import {
  artifactPromptVersion,
  buildArtifactContext,
} from "../src/discovery/artifact-context.ts";
import { discoveryRequestBody } from "../src/discovery/model-adapter.ts";
import { releaseModelPilot } from "../src/discovery/release-model-pilot.ts";
import { artifactFixture } from "../tests/artifact-evaluation.ts";
import { prepareComparisonFixture } from "./discovery-evaluation.mjs";

export const pilotWorkloads = ["discovery", "artifact"];

export function pilotSha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export async function prepareReleaseModelPilot() {
  const discovery = await prepareComparisonFixture({
    prompt: "control",
    scenario: "complete-process",
    turn: 1,
  });
  const source = artifactFixture("complete-process");
  const artifact = buildArtifactContext(source);
  assert.ok(artifact.ok, "Expected scoped synthetic artifact context.");
  const inputs = {
    discovery: { context: discovery.context, fixture: discovery },
    artifact: { context: artifact.value, source },
  };
  const slots = Object.fromEntries(
    pilotWorkloads.map((workload) => {
      const input = inputs[workload];
      const slot = releaseModelPilot[workload];
      const profile = resolveOpenAiProfile(workload, slot.profileId);
      const body =
        workload === "discovery"
          ? discoveryRequestBody(input.context, profile.id)
          : artifactRequestBody(input.context, profile, slot.outputTokenLimit);
      const request = JSON.parse(body);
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
      const standardMaximumMicroUsd = estimateOpenAiMicroUsd(
        profile.modelId,
        slot.inputTokenLimit,
        slot.outputTokenLimit,
      );
      assert.ok(standardMaximumMicroUsd <= slot.reserveMicroUsd);
      return [
        workload,
        {
          ...input,
          ...slot,
          profile,
          body,
          requestSha256: pilotSha256(body),
          promptVersion:
            workload === "discovery"
              ? discoveryPromptVersion
              : artifactPromptVersion,
          standardMaximumMicroUsd,
        },
      ];
    }),
  );
  assert.equal(
    pilotWorkloads.reduce(
      (sum, workload) => sum + slots[workload].reserveMicroUsd,
      0,
    ),
    releaseModelPilot.maximumMicroUsd,
  );
  return slots;
}
