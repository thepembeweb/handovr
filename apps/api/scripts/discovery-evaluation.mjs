import assert from "node:assert/strict";
import { lstat, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeTurnResultSchema } from "@handovr/contracts";
import {
  buildAnalysisContext,
  createDiscoveryExecutor,
} from "@handovr/discovery/runtime";
import { readGold } from "../../../packages/discovery/tests/evaluation/evaluation.ts";
import { simulation } from "../../../packages/discovery/tests/evaluation/simulation.ts";
import {
  applyDiagnosticPrompt,
  assertComparisonContext,
  comparisonFixtureRevision,
  comparisonGoldRubric,
  compactnessInstruction,
  diagnosticComparisonSchema,
} from "../src/discovery/diagnostic-comparison.ts";
import { discoveryStreamingRequestBody } from "../src/discovery/diagnostic-stream.ts";
import { discoveryRequestBody } from "../src/discovery/model-adapter.ts";
import { countLocalTokens } from "./discovery-tokenizer.mjs";

export async function prepareComparisonFixture(selection) {
  const { scenario: id, turn } = diagnosticComparisonSchema.parse(selection);
  const gold = readGold(comparisonFixtureRevision);
  assert.equal(gold.version, comparisonGoldRubric);
  const scenario = gold.scenarios.find((item) => item.id === id);
  const annotatedTurn = scenario?.turns[turn - 1];
  assert.ok(annotatedTurn, "Expected an approved synthetic comparison turn.");
  const sim = simulation(scenario.id, scenario.objective);
  const request = sim.admit(annotatedTurn.answer);
  const signal = new AbortController().signal;
  const loaded = await sim.repo.loadTurn(request, signal);
  assert.ok(loaded.ok, "Expected scoped synthetic evidence.");
  const context = buildAnalysisContext(
    loaded.value.context,
    sim.now(),
    sim.liveUntil,
    [],
  );
  assert.ok(context, "Expected bounded comparison context.");
  assertComparisonContext(context, selection);
  return { context, scenario, annotatedTurn, turn, sim, request };
}

export function measureComparisonEnvelope(context, profile, comparison) {
  const control = discoveryStreamingRequestBody(
    discoveryRequestBody(context, profile),
  );
  const candidate = discoveryStreamingRequestBody(
    applyDiagnosticPrompt(discoveryRequestBody(context, profile), {
      ...comparison,
      prompt: "compact",
    }),
  );
  const { instructions: controlInstructions, ...controlOptions } =
    JSON.parse(control);
  const { instructions: candidateInstructions, ...candidateOptions } =
    JSON.parse(candidate);
  assert.deepEqual(
    candidateOptions,
    controlOptions,
    "Only instructions may differ.",
  );
  assert.equal(
    candidateInstructions,
    controlInstructions + "\n" + compactnessInstruction,
  );
  const useCompact = comparison.prompt === "compact";
  const instructions = useCompact ? candidateInstructions : controlInstructions;
  const body = useCompact ? candidate : control;
  const tokens = countLocalTokens([body]);
  return {
    contextBytes: Buffer.byteLength(controlOptions.input[0].content),
    promptBytes: Buffer.byteLength(instructions),
    schemaBytes: Buffer.byteLength(
      JSON.stringify(controlOptions.text.format.schema),
    ),
    requestBytes: Buffer.byteLength(body),
    localSerializedTokens: tokens?.counts[0] ?? null,
    tokenizer: tokens ? { name: "o200k_base", version: tokens.version } : null,
    requestParity: { onlyInstructionsDiffer: true },
  };
}

export async function applyComparisonProposal(
  fixture,
  proposal,
  modelId,
  signal,
) {
  const validated = analyzeTurnResultSchema.parse(proposal);
  const { context, sim, request } = fixture;
  let qualification = null;
  const execute = createDiscoveryExecutor({
    repository: sim.repo,
    now: sim.now,
    generateId: sim.generateId,
    model: {
      modelId,
      async analyzeTurn(rebuilt) {
        assert.deepEqual(
          rebuilt,
          context,
          "Simulation must apply to the submitted context.",
        );
        return { ok: true, value: validated };
      },
    },
    observe(event) {
      if (event.event === "proposal_checked")
        qualification = event.qualification ?? null;
    },
  });
  const before = sim.snapshot().discovery.coverageScore;
  const applied = await execute(request, { signal });
  const after = sim.snapshot();
  const question = "question" in applied ? (applied.question ?? null) : null;
  return {
    application: {
      outcome: applied.kind,
      reason: "reason" in applied ? applied.reason : null,
      qualification,
      committed: "committed" in applied && applied.committed !== undefined,
      coverageBefore: before,
      coverageAfter: after.discovery.coverageScore,
      appliedClaimIds: after.claims.map(({ id }) => id),
      appliedGapIds: after.gaps.map(({ id }) => id),
      appliedContradictionIds: after.contradictions.map(({ id }) => id),
    },
    question,
    metrics: {
      proposalBytes: Buffer.byteLength(JSON.stringify(validated)),
      proposedClaims: validated.newClaims.length,
      newGaps: validated.newGaps.length,
      resolvedGaps: validated.resolvedGaps.length,
      contradictions: validated.potentialContradictions.length,
      coverageUpdates: validated.coverageUpdates.length,
      sourceReferences:
        validated.newClaims.reduce(
          (sum, item) => sum + item.sourceTurnIds.length,
          0,
        ) +
        validated.coverageUpdates.reduce(
          (sum, item) => sum + item.evidenceTurnIds.length,
          0,
        ) +
        Number(validated.callerIntent !== undefined),
    },
  };
}

export function buildQualityRecord(identity, fixture, proposal, evaluated) {
  assert.match(identity.sourceSha ?? "", /^[0-9a-f]{40}$/u);
  assert.equal(identity.scenario, fixture.scenario.id);
  assert.equal(identity.turn, fixture.turn);
  assert.equal(identity.fixtureRevision, comparisonFixtureRevision);
  const goldClaimIds = fixture.scenario.claims.flatMap(([, , turn], i) =>
    turn === fixture.turn ? ["gold:" + (i + 1)] : [],
  );
  return {
    runId: identity.runId,
    sourceSha: identity.sourceSha,
    fixtureRevision: identity.fixtureRevision,
    scenario: identity.scenario,
    turn: identity.turn,
    promptVersion: identity.promptVersion,
    modelProfileId: identity.modelProfileId,
    proposal: analyzeTurnResultSchema.parse(proposal),
    evidenceReferences: { sourceTurnId: fixture.request.turnId, goldClaimIds },
    application: evaluated.application,
    question: evaluated.question,
    goldRubricVersion: comparisonGoldRubric,
    reviewer: {
      claims: [
        {
          goldClaimId: null,
          proposedClaimId: null,
          semanticSupport: null,
          evidenceValid: null,
          conditionPreserved: null,
          exceptionPreserved: null,
          quantityPreserved: null,
          unitPreserved: null,
          negationPreserved: null,
          uncertaintyPreserved: null,
          directOrInferred: null,
          unsupportedAssertion: null,
          duplicateAssertion: null,
          missingConsequentialFact: null,
          mismatchRationale: null,
        },
      ],
      metrics: Object.fromEntries(
        [
          "claimPrecision",
          "claimRecall",
          "provenanceValidity",
          "gapRecall",
          "contradictionRecall",
          "questionRelevance",
          "deterministicSecurity",
        ].map((name) => [name, { numerator: null, denominator: null }]),
      ),
      verdict: null,
      mismatchRationale: null,
    },
  };
}

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));

export async function prepareQualityDirectory(root = repoRoot) {
  const destination = join(root, ".m6-evaluation-records");
  try {
    await mkdir(destination, { mode: 0o700 });
  } catch (error) {
    if (error?.code !== "EEXIST")
      throw new Error("Cannot create restricted quality directory.");
  }
  const info = await lstat(destination);
  if (
    !info.isDirectory() ||
    (process.platform !== "win32" && info.mode & 0o077)
  )
    throw new Error("Quality directory must be a private local directory.");
  return destination;
}

export async function writeQualityRecord(destination, record) {
  assert.match(record.runId, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u);
  await writeFile(
    join(destination, record.runId + ".json"),
    JSON.stringify(record, null, 2) + "\n",
    {
      flag: "wx",
      mode: 0o600,
    },
  );
}
