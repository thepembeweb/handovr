import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { openAiDiscoveryModel } from "../src/discovery/model-adapter.ts";
import {
  readGold,
  readRemediationGold,
  runScenario,
  scoreScenario,
} from "../../../packages/discovery/tests/evaluation/evaluation.ts";
import { wireProposal } from "../../../packages/discovery/tests/evaluation/scripted-model.ts";

const selected = new Map([
  ["complete-process", [1, 3]],
  ["hidden-exception", [2]],
  ["missing-approval", [2]],
  ["contradictory-durations", [2]],
  ["expense-approval", [1]],
  ["eval-r01-006", [1]],
  ["unsupported-business-rule", [1]],
  ["explicit-termination", []],
  ["consent-and-scope", []],
]);
const variants = ["indented", "compact", "shortReferences"];
const allScenarios = [
  ...readGold().scenarios,
  ...readRemediationGold().scenarios,
];

function shortenRefs(proposal) {
  const refs = new Map(
    proposal.newClaims.map((claim, index) => [
      claim.proposalRef,
      "proposal:" + (index + 1),
    ]),
  );
  const resolve = (ref) => refs.get(ref) ?? ref;
  return {
    ...proposal,
    newClaims: proposal.newClaims.map((claim) => ({
      ...claim,
      proposalRef: resolve(claim.proposalRef),
    })),
    newGaps: proposal.newGaps.map((gap) => ({
      ...gap,
      relatedClaimRefs: gap.relatedClaimRefs.map(resolve),
    })),
    potentialContradictions: proposal.potentialContradictions.map((item) => ({
      ...item,
      claimRefs: item.claimRefs.map(resolve),
    })),
    resolvedGaps: proposal.resolvedGaps.map((gap) => ({
      ...gap,
      supportingClaimRefs: gap.supportingClaimRefs.map(resolve),
    })),
  };
}

function stableResult(run) {
  return {
    ...run,
    transcript: run.transcript.map(({ elapsedMs: _elapsed, ...turn }) => turn),
  };
}

const serialized = [];
const cases = [];
const controls = [];
for (const [id, turns] of selected) {
  const scenario = allScenarios.find((entry) => entry.id === id);
  assert.ok(scenario, id);
  const baseline = await runScenario(scenario);
  assert.deepEqual(scoreScenario(scenario, baseline).failures, [], id);
  for (const variant of variants) {
    let submissions = 0;
    const seen = new Set();
    const replay = await runScenario(scenario, (model) => ({
      ...model,
      async analyzeTurn(context, signal, observe, isActive) {
        const outcome = await model.analyzeTurn(context, signal);
        const turn = turns.find(
          (ordinal) =>
            context.data.currentTurn.id === "turn:synthetic-" + ordinal,
        );
        if (turn === undefined) return outcome;
        assert.ok(outcome.ok, id);
        assert.ok(!seen.has(turn), id);
        seen.add(turn);
        const wire = wireProposal(outcome.value);
        const text =
          variant === "indented"
            ? JSON.stringify(wire, null, 2)
            : JSON.stringify(
                variant === "shortReferences" ? shortenRefs(wire) : wire,
              );
        serialized.push({ scenario: id, turn, variant, text });
        const adapter = openAiDiscoveryModel(
          { apiKey: "synthetic-only" },
          async () => {
            submissions++;
            return Response.json({
              status: "completed",
              model: "gpt-4.1-mini-2025-04-14",
              output: [
                {
                  type: "message",
                  role: "assistant",
                  content: [{ type: "output_text", text }],
                },
              ],
            });
          },
        );
        return adapter.analyzeTurn(context, signal, observe, isActive);
      },
    }));
    assert.equal(submissions, turns.length, id);
    assert.deepEqual(scoreScenario(scenario, replay).failures, [], id);
    assert.deepEqual(
      stableResult(replay),
      stableResult(baseline),
      id + " " + variant,
    );
  }
  if (turns.length) {
    for (const turn of turns) {
      const outcome = baseline.transcript[turn - 1].outcome;
      cases.push({
        scenario: id,
        turn,
        outcome: outcome.kind,
        reason: outcome.reason ?? null,
      });
    }
  } else {
    assert.equal(baseline.invocations, 0, id);
    const outcome = baseline.transcript[0].outcome;
    controls.push({
      scenario: id,
      turn: 1,
      invocations: 0,
      outcome: outcome.kind,
      reason: outcome.reason,
    });
  }
}

// tiktoken may download the vocabulary on cache miss. This command only
// reads the local vocabulary and reports unavailable counts on a cache miss.
const tokenize = [
  "import json, sys, tiktoken, tiktoken.load",
  "def no_download(path):",
  "    raise RuntimeError('Local tokenizer vocabulary unavailable')",
  "tiktoken.load.read_file = no_download",
  "enc = tiktoken.get_encoding('o200k_base')",
  "print(json.dumps({'version': tiktoken.__version__, 'counts': [len(enc.encode_ordinary(text)) for text in json.load(sys.stdin)]}))",
].join("\n");
const python = spawnSync("python", ["-X", "utf8", "-c", tokenize], {
  input: JSON.stringify(serialized.map(({ text }) => text)),
  encoding: "utf8",
  timeout: 5000,
});
const tokens = python.status === 0 ? JSON.parse(python.stdout) : null;
if (tokens) assert.equal(tokens.counts.length, serialized.length);
const totals = Object.fromEntries(
  variants.map((variant) => [variant, { bytes: 0, tokens: tokens ? 0 : null }]),
);
for (const entry of cases) {
  entry.measurements = {};
  for (const variant of variants) {
    const index = serialized.findIndex(
      (sample) =>
        sample.scenario === entry.scenario &&
        sample.turn === entry.turn &&
        sample.variant === variant,
    );
    assert.ok(index >= 0);
    const bytes = Buffer.byteLength(serialized[index].text);
    const count = tokens?.counts[index] ?? null;
    entry.measurements[variant] = { bytes, tokens: count };
    totals[variant].bytes += bytes;
    if (count !== null) totals[variant].tokens += count;
  }
}
assert.equal(cases.length, 8);
assert.equal(controls.length, 2);
console.log(
  JSON.stringify(
    {
      mode: "offline_scripted_replay",
      tokenizer: tokens
        ? { name: "o200k_base", version: tokens.version }
        : null,
      totals,
      cases,
      controls,
      simulatedStateEquality: true,
      goldOutcomesPreserved: true,
      providerSubmissions: 0,
    },
    null,
    2,
  ),
);
