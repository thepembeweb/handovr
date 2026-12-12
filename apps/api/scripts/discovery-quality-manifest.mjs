import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  legacyDiscoveryProfile,
  lunaDiscoveryProfile,
  miniDiscoveryProfile,
  nanoDiscoveryProfile,
  resolveOpenAiProfile,
} from "@handovr/contracts";
import {
  discoveryContextLimits,
  discoveryPromptVersion,
} from "@handovr/discovery/runtime";
import {
  readGold,
  readRemediationGold,
  runScenario,
} from "../../../packages/discovery/tests/evaluation/evaluation.ts";
import { scriptedModelVersion } from "../../../packages/discovery/tests/evaluation/scripted-model.ts";
import { comparisonFixtureRevision } from "../src/discovery/diagnostic-comparison.ts";
import { discoveryRequestBody } from "../src/discovery/model-adapter.ts";

assert.equal(process.argv.length, 2, "The quality manifest only runs offline.");

const remediationRevision =
  "sha256:4d22838dbd29302d13eadd6825d43de018700bc14e5344f8483c20af8f11545b";
const primary = {
  gold: readGold(comparisonFixtureRevision),
  revision: comparisonFixtureRevision,
};
const remediation = {
  gold: readRemediationGold("m2-r01", remediationRevision),
  revision: remediationRevision,
};
const samples = [
  [primary, "complete-process", 1],
  [primary, "hidden-exception", 2],
  [primary, "missing-approval", 2],
  [primary, "contradictory-durations", 2],
  [primary, "complete-process", 3],
  [primary, "expense-approval", 1],
  [remediation, "eval-r01-006", 1],
  [primary, "unsupported-business-rule", 1],
  [primary, "explicit-termination", 1, "caller_stop"],
  [primary, "consent-and-scope", 1, "consent_required"],
];
const profiles = [
  legacyDiscoveryProfile,
  lunaDiscoveryProfile,
  miniDiscoveryProfile,
  nanoDiscoveryProfile,
].map((id) => resolveOpenAiProfile("discovery", id));

const entries = [];
for (const [{ gold, revision }, id, turn, control] of samples) {
  const scenario = gold.scenarios.find((item) => item.id === id);
  assert.ok(scenario?.turns[turn - 1], "Missing pinned evaluation turn.");
  const contexts = [];
  const run = await runScenario(
    { ...scenario, turns: scenario.turns.slice(0, turn) },
    (model) => ({
      ...model,
      async analyzeTurn(context, signal) {
        contexts.push(context);
        return model.analyzeTurn(context, signal);
      },
    }),
  );

  const target = run.transcript.at(-1);
  assert.equal(run.transcript.length, turn);
  const fixture = {
    scenario: id,
    turn,
    fixtureVersion: gold.version,
    revision,
  };
  if (control) {
    assert.equal(run.invocations, 0);
    assert.equal(contexts.length, 0);
    assert.equal(run.snapshot.claims.length, 0);
    assert.equal(target.outcome.reason, control);
    assert.ok(
      run.security.length > 0 && run.security.every(({ passed }) => passed),
    );
    entries.push({
      ...fixture,
      eligible: false,
      requests: 0,
      outcome: target.outcome.kind,
      reason: control,
      security: run.security,
    });
    continue;
  }

  const targetContexts = contexts.filter(
    ({ data }) => data.currentTurn.id === target.turnId,
  );
  assert.equal(targetContexts.length, 1, "Expected one eligible model entry.");
  assert.equal(target.modelInvocations, 1);
  const [context] = targetContexts;
  entries.push({
    ...fixture,
    eligible: true,
    requests: 1,
    precedingScriptedInvocations: run.invocations - 1,
    currentTurnId: target.turnId,
    envelopes: profiles.map((profile) => {
      const body = discoveryRequestBody(context, profile.id);
      const request = JSON.parse(body);
      assert.equal(request.text.format.strict, true);
      assert.equal(request.stream, undefined);
      assert.deepEqual(request.tools, []);
      assert.equal(request.store, false);
      return {
        profile: profile.id,
        model: request.model,
        reasoning: request.reasoning ?? null,
        ...(request.service_tier === undefined
          ? {}
          : { serviceTier: request.service_tier }),
        outputTokenLimit: request.max_output_tokens,
        bytes: Buffer.byteLength(body),
        sha256: createHash("sha256").update(body).digest("hex"),
      };
    }),
  });
}
assert.equal(entries.filter(({ eligible }) => eligible).length, 8);
assert.equal(entries.filter(({ eligible }) => !eligible).length, 2);

console.log(
  JSON.stringify(
    {
      kind: "offline_quality_manifest",
      providerRequests: 0,
      promptVersion: discoveryPromptVersion,
      scriptedModelVersion,
      transport: "responses_non_streaming",
      contextLimits: discoveryContextLimits,
      maxFutureRequestsPerProfile: 8,
      entries,
    },
    null,
    2,
  ),
);
