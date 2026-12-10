import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  buildAnalysisContext,
  createDiscoveryExecutor,
  discoveryContextLimits,
  discoveryPromptVersion,
  questionHistoryEntries,
} from "@handovr/discovery/runtime";
import {
  discoveryDiagnosticIdentity,
  diagnosticScenario,
  runDiscoveryDiagnostic,
  selectDiscoveryDiagnostic,
} from "../src/discovery/diagnostic.ts";
import { discoveryStreamingRequestBody } from "../src/discovery/diagnostic-stream.ts";
import { discoveryRequestBody } from "../src/discovery/model-adapter.ts";
import { readGold } from "../../../packages/discovery/tests/evaluation/evaluation.ts";
import {
  scriptedModel,
  wireProposal,
} from "../../../packages/discovery/tests/evaluation/scripted-model.ts";
import { simulation } from "../../../packages/discovery/tests/evaluation/simulation.ts";
import {
  applyComparisonProposal,
  buildQualityRecord,
  measureComparisonEnvelope,
  prepareComparisonFixture,
  prepareQualityDirectory,
  writeQualityRecord,
} from "./discovery-evaluation.mjs";

const liveArguments = process.argv.slice(2);
const { mode, profile, observationMode, comparison, retainQualityRecord } =
  selectDiscoveryDiagnostic(liveArguments);
let sourceSha;
try {
  const gitOptions = {
    cwd: fileURLToPath(new URL("../../../", import.meta.url)),
    encoding: "utf8",
    timeout: 1500,
    stdio: ["ignore", "pipe", "ignore"],
  };
  const changes = execFileSync("git", ["status", "--porcelain"], gitOptions);
  if (changes.length) throw new Error("Dirty worktree");
  sourceSha = execFileSync("git", ["rev-parse", "HEAD"], gitOptions).trim();
} catch {
  // A dirty or copied source tree can still report timing without an exact SHA.
}

async function prepareSupplierContext() {
  const scenario = readGold().scenarios.find(
    ({ id }) => id === diagnosticScenario,
  );
  assert.ok(scenario?.turns[0], "Expected the first synthetic supplier turn");
  const sim = simulation(scenario.id, scenario.objective);
  const request = sim.admit(scenario.turns[0].answer);
  const loaded = await sim.repo.loadTurn(request, new AbortController().signal);
  assert.equal(loaded.ok, true, "Expected synthetic context authority");
  const context = buildAnalysisContext(
    loaded.value.context,
    sim.now(),
    sim.liveUntil,
    [],
  );
  assert.ok(context, "Expected bounded supplier context");
  return context;
}

if (mode === "authorized_live_provider") {
  const cancellation = new AbortController();
  const interrupt = () => cancellation.abort();
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  try {
    let destination;
    let fixture;
    let proposal;
    const result = await runDiscoveryDiagnostic({
      apiKey: process.env.OPENAI_API_KEY ?? "",
      signal: cancellation.signal,
      prepare: comparison
        ? async () => {
            if (retainQualityRecord)
              destination = await prepareQualityDirectory();
            fixture = await prepareComparisonFixture(comparison);
            return fixture.context;
          }
        : prepareSupplierContext,
      sourceSha,
      comparison,
      ...(comparison && {
        observeValidatedProposal: (value) => {
          proposal = value;
        },
      }),
      profile,
      observationMode,
      liveArguments,
    });
    let evaluation;
    if (fixture && proposal && !cancellation.signal.aborted) {
      const evaluated = await applyComparisonProposal(
        fixture,
        proposal,
        result.model,
        cancellation.signal,
      ).catch(() => undefined);
      let qualityRecordRetained = false;
      if (evaluated && destination && !cancellation.signal.aborted) {
        try {
          await writeQualityRecord(
            destination,
            buildQualityRecord(result, fixture, proposal, evaluated),
          );
          qualityRecordRetained = true;
        } catch {
          // Preserve the redacted receipt even if local quality retention fails.
          process.exitCode = 1;
        }
      }
      if (evaluated)
        evaluation = {
          ...evaluated.metrics,
          applicationOutcome: evaluated.application.outcome,
          applicationReason: evaluated.application.reason,
          questionIntent: evaluated.question?.intent ?? null,
          qualityRecordRetained,
        };
    }
    console.log(
      JSON.stringify({ ...result, ...(evaluation && { evaluation }) }, null, 2),
    );
    if (
      result.outcome !== "ok" ||
      result.responseAccounting?.modelIdentity !== "exact_match" ||
      (comparison &&
        (!evaluation ||
          ["failure", "cancelled"].includes(evaluation.applicationOutcome) ||
          result.responseAccounting.pricingAttribution !== "profile_rates" ||
          (retainQualityRecord && !evaluation.qualityRecordRetained)))
    )
      process.exitCode = 1;
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
} else {
  if (comparison) {
    const { context } = await prepareComparisonFixture(comparison);
    console.log(
      JSON.stringify(
        {
          ...discoveryDiagnosticIdentity(
            sourceSha,
            profile,
            observationMode,
            comparison,
          ),
          ...measureComparisonEnvelope(context, profile, comparison),
          mode,
          adapterEntries: 0,
          transportSubmissions: 0,
          transportEntered: false,
          usage: { state: "not_requested" },
        },
        null,
        2,
      ),
    );
  } else {
    await dryRun();
  }
}

async function dryRun() {
  const startedAt = performance.now();
  const byteLength = (text) => Buffer.byteLength(text, "utf8");
  const report = [];
  const observeRequest = (body) =>
    observationMode === "streaming"
      ? discoveryStreamingRequestBody(body)
      : body;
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
          const body = observeRequest(discoveryRequestBody(context, profile));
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
          const wire = wireProposal(outcome.value);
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
  const representative = await prepareSupplierContext();
  const nonStreamingBody = discoveryRequestBody(representative, profile);
  const observedBody = observeRequest(nonStreamingBody);
  const requestBytes = byteLength(observedBody);
  let requestParity;
  if (observationMode === "streaming") {
    const { stream, ...rest } = JSON.parse(observedBody);
    assert.equal(stream, true);
    assert.deepEqual(
      rest,
      JSON.parse(nonStreamingBody),
      "The streaming envelope must differ only by stream=true",
    );
    requestParity = {
      onlyStreamOptionAdded: true,
      nonStreamingBytes: byteLength(nonStreamingBody),
      streamingBytes: requestBytes,
    };
  }
  assert.equal(
    requestBytes,
    report[0]?.requestBytes,
    "The standalone fixture must match the representative envelope",
  );
  console.log(
    JSON.stringify(
      {
        ...discoveryDiagnosticIdentity(sourceSha, profile, observationMode),
        ...requestMetrics,
        mode,
        requestBytes,
        ...(requestParity && { requestParity }),
        elapsedMs: performance.now() - startedAt,
        adapterEntries: 0,
        transportSubmissions: 0,
        transportEntered: false,
        usage: { state: "not_requested" },
        samples: report,
      },
      null,
      2,
    ),
  );
}
