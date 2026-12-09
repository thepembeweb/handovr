import assert from "node:assert/strict";
import {
  createDiscoveryExecutor,
  discoveryContextLimits,
  discoveryPromptVersion,
  questionHistoryEntries,
} from "@handovr/discovery/runtime";
import { discoveryRequestBody } from "../src/discovery/model-adapter.ts";
import { readGold } from "../../../packages/discovery/tests/evaluation/evaluation.ts";
import { scriptedModel } from "../../../packages/discovery/tests/evaluation/scripted-model.ts";
import { simulation } from "../../../packages/discovery/tests/evaluation/simulation.ts";

assert.deepEqual(process.argv.slice(2), ["--dry-run"], "Specify --dry-run.");
const byteLength = (text) => Buffer.byteLength(text, "utf8");
const report = [];
const selected = new Set([
  "complete-process",
  "hidden-exception",
  "missing-approval",
  "contradictory-durations",
  "explicit-termination",
]);
let requestMetrics;
for (const scenario of readGold().scenarios.filter(({ id }) =>
  selected.has(id),
)) {
  const sim = simulation(scenario.id, scenario.objective);
  const model = scriptedModel(scenario.id, () => {});
  const questions = [];
  let preceding;
  let turn = 0;
  const execute = createDiscoveryExecutor({
    repository: sim.repo,
    now: sim.now,
    generateId: sim.generateId,
    model: {
      modelId: model.modelId,
      async analyzeTurn(context, signal) {
        const body = discoveryRequestBody(context);
        const request = JSON.parse(body);
        requestMetrics ??= {
          model: request.model,
          promptVersion: discoveryPromptVersion,
          promptBytes: byteLength(request.instructions),
          schemaBytes: byteLength(JSON.stringify(request.text.format.schema)),
          outputTokenLimit: request.max_output_tokens,
          contextLimits: discoveryContextLimits,
        };
        const outcome = await model.analyzeTurn(context, signal);
        assert.equal(outcome.ok, true, "Expected a scripted proposal");
        const proposal = outcome.value;
        const wire = {
          ...proposal,
          callerIntent: proposal.callerIntent ?? null,
          newClaims: proposal.newClaims.map((claim) => ({
            ...claim,
            uncertainty: claim.uncertainty ?? null,
          })),
          coverageUpdates: proposal.coverageUpdates.map((update) => ({
            ...update,
            reason: update.reason ?? null,
          })),
        };
        const { data } = context;
        report.push({
          scenario: scenario.id,
          turn,
          contextBytes: byteLength(request.input[0].content),
          requestBytes: byteLength(body),
          contextCounts: {
            claims: data.claims.length,
            recentTurns: data.recentTurns.length,
            gaps: data.gaps.length,
            contradictions: data.contradictions.length,
            questionHistory: data.priorQuestionKeys.length,
          },
          scriptedProposalBytes: byteLength(JSON.stringify(wire)),
          proposalClaims: wire.newClaims.length,
          proposalCoverageUpdates: wire.coverageUpdates.length,
          proposalContradictions: wire.potentialContradictions.length,
          proposalExceptions: wire.newClaims.filter(
            ({ type }) => type === "exception",
          ).length,
        });
        return outcome;
      },
    },
  });
  for (const { answer } of scenario.turns) {
    turn++;
    const result = await execute(sim.admit(answer), {
      signal: new AbortController().signal,
      questionAttempts: questions,
      questionHistory: questions.flatMap(questionHistoryEntries),
      precedingQuestion: preceding,
    });
    if (result.kind === "close" && result.reason === "caller_stop")
      report.push({
        scenario: scenario.id,
        turn,
        deterministicStop: true,
        requestBytes: 0,
        scriptedProposalBytes: 0,
      });
    if (result.kind === "close") break;
    if ("question" in result && result.question) {
      questions.push(result.question);
      preceding = {
        question: result.question,
        delivery: "pending",
        interrupted: false,
      };
    }
  }
}
console.log(JSON.stringify({ ...requestMetrics, samples: report }, null, 2));
