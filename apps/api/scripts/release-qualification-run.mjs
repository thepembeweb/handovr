import { isDeepStrictEqual } from "node:util";
import { randomUUID } from "node:crypto";
import { comparisonFixtureRevision } from "../src/discovery/diagnostic-comparison.ts";
import { openAiDiscoveryModel } from "../src/discovery/model-adapter.ts";
import { openAiArtifactModel } from "../src/discovery/artifact-model-adapter.ts";
import {
  applyComparisonProposal,
  buildQualityRecord,
} from "./discovery-evaluation.mjs";
import { pilotSha256 } from "./release-model-pilot-fixtures.mjs";
import {
  prepareQualification,
  verifyQualificationRecords,
} from "./release-qualification-approval.mjs";

const origin = "https://api.openai.com/v1/";
const requestIdPattern = /^req_[A-Za-z0-9_-]{1,128}$/u;

function requestInScope(response, scope) {
  return (
    response.headers.get("openai-project") === scope.project &&
    response.headers.get("openai-organization") === scope.organization
  );
}

export async function runQualification(
  { workload, apiKey, signal },
  {
    send,
    authority,
    records,
    readCleanSource,
    operator,
    host,
    runArtifactWorker,
  },
) {
  const slot = await prepareQualification(workload);
  const identity = { workload, sourceSha: readCleanSource(), operator, host };
  if (
    !apiKey?.trim() ||
    typeof send !== "function" ||
    (workload === "m2" && typeof runArtifactWorker !== "function")
  )
    throw new Error("Qualification execution dependencies are unavailable.");
  signal.throwIfAborted();
  const raw = await records.readApproval(slot.approvalId, signal);
  const approvalDigest = pilotSha256(JSON.stringify(raw));

  async function recheck() {
    signal.throwIfAborted();
    const [current, proof] = await Promise.all([
      records.readApproval(slot.approvalId, signal),
      records.readReconciliation(raw?.evidenceId, signal),
    ]);
    if (
      readCleanSource() !== identity.sourceSha ||
      pilotSha256(JSON.stringify(current)) !== approvalDigest
    )
      throw new Error("Qualification source or approval changed.");
    return verifyQualificationRecords(
      current,
      proof,
      slot,
      identity,
      Date.now(),
    );
  }

  const approval = await recheck();
  const headers = {
    authorization: "Bearer " + apiKey,
    "content-type": "application/json",
    "OpenAI-Organization": approval.scope.organization,
    "OpenAI-Project": approval.scope.project,
  };
  const modelMetadata = await send(
    origin + "models/" + encodeURIComponent(slot.profile.modelId),
    {
      method: "GET",
      headers,
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    },
  );
  if (
    modelMetadata.status !== 200 ||
    !requestInScope(modelMetadata, approval.scope) ||
    (await modelMetadata.json()).id !== slot.profile.modelId
  )
    throw new Error(
      "Qualification project and model identity could not be confirmed.",
    );

  await recheck();
  let submitted = false;
  let claimed = false;
  let providerRequestId;
  let receipt;
  let evidence;
  let status = "stopped";
  let executionStarted;
  const modelSettings = { apiKey, profile: slot.profile.id };

  // The provider transport never acquires or renews attempt authority.
  const transport = async (url, init) => {
    if (
      submitted ||
      url !== origin + "responses" ||
      init?.method !== "POST" ||
      init.redirect !== "error" ||
      init.body !== slot.body
    )
      throw new Error("Qualification refused a different or repeated request.");
    const active = AbortSignal.any([signal, init.signal]);
    if (workload === "m2") {
      await authority.verifyProtection(approval.ruleset, active);
      await recheck();
    }
    if (submitted)
      throw new Error("Qualification request is already submitted.");
    active.throwIfAborted();
    if (!claimed)
      throw new Error("Qualification attempt claim is unavailable.");
    if (
      Date.now() >= approval.endsAtUtc ||
      readCleanSource() !== identity.sourceSha
    )
      throw new Error("Qualification source or execution window changed.");
    submitted = true;
    const response = await send(url, {
      ...init,
      headers,
      signal: active,
    });
    const identifier = response.headers.get("x-request-id");
    if (identifier && requestIdPattern.test(identifier))
      providerRequestId = identifier;
    if (!requestInScope(response, approval.scope))
      throw new Error("Qualification response scope is unconfirmed.");
    return response;
  };

  function verifyResponse(result) {
    receipt = { usage: result.usage, accounting: result.accounting };
    return (
      result.ok &&
      providerRequestId !== undefined &&
      result.accounting?.pricingAttribution === "profile_rates" &&
      result.usage?.inputTokens === slot.exactInputTokens &&
      result.usage.outputTokens <= slot.outputTokenLimit &&
      Number.isFinite(result.usage.estimatedMicroUsd) &&
      result.usage.estimatedMicroUsd >= 0 &&
      result.usage.estimatedMicroUsd <= Number(slot.maximumUsd) * 1e6
    );
  }

  const report = {
    runId: slot.reportId,
    assignment: "m6-j-001-la02-qualification",
    workload,
    sourceSha: identity.sourceSha,
    requestSha256: slot.requestSha256,
    approvalDigest,
    model: slot.profile.modelId,
  };
  try {
    await authority.claim(
      { workload, sourceSha: identity.sourceSha, protection: approval.ruleset },
      signal,
    );
    claimed = true;
    await authority.verifyProtection(approval.ruleset, signal);
    await recheck();

    executionStarted = performance.now();
    const execution = AbortSignal.any([
      signal,
      AbortSignal.timeout(slot.deadlineMs),
    ]);
    if (workload === "m1") {
      const model = openAiDiscoveryModel(modelSettings, transport);
      const result = await model.analyzeTurn(slot.context, execution);
      if (verifyResponse(result)) {
        const evaluated = await applyComparisonProposal(
          slot.fixture,
          result.value,
          model.modelId,
          execution,
        );
        if (
          evaluated.application.committed &&
          !["failure", "cancelled"].includes(evaluated.application.outcome)
        )
          evidence = buildQualityRecord(
            {
              ...report,
              fixtureRevision: comparisonFixtureRevision,
              scenario: slot.fixture.scenario.id,
              turn: slot.fixture.turn,
              promptVersion: slot.promptVersion,
              modelProfileId: slot.profile.id,
            },
            slot.fixture,
            result.value,
            evaluated,
          );
      }
    } else {
      const model = openAiArtifactModel(
        {
          ...modelSettings,
          timeoutMs: 95000,
          outputTokens: slot.outputTokenLimit,
        },
        transport,
      );
      const workerModel = {
        ...model,
        async generate(context, workerSignal) {
          // PostgreSQL reorders object keys. Preserve the counted bytes only
          // after comparing all reconstructed JSON values and array order.
          if (
            !isDeepStrictEqual(
              JSON.parse(context.json),
              JSON.parse(slot.context.json),
            )
          )
            return {
              ok: false,
              code: "invalid_output",
              responseConfirmed: false,
            };
          const result = await model.generate(slot.context, workerSignal);
          return verifyResponse(result)
            ? result
            : { ok: false, code: "invalid_output", responseConfirmed: false };
        },
      };
      evidence = await runArtifactWorker(
        slot,
        workerModel,
        approval.localDatabase,
        execution,
      );
    }
    execution.throwIfAborted();
    if (
      submitted &&
      evidence &&
      performance.now() - executionStarted <= slot.deadlineMs
    )
      status = "awaiting_independent_adjudication";
  } finally {
    // An ambiguous claim response may still have consumed the shared ref.
    // The fixed ref remains the authority, even if retaining a report fails.
    await records.write(
      {
        ...report,
        runId: claimed ? report.runId : randomUUID(),
        status,
        sharedClaimConfirmed: claimed,
        submissions: submitted ? 1 : 0,
        providerRequestId,
        receipt,
        evidence,
        elapsedMs:
          executionStarted === undefined
            ? undefined
            : Math.ceil(performance.now() - executionStarted),
      },
      AbortSignal.timeout(10000),
      { durable: true },
    );
  }
  return { workload, status, submissions: submitted ? 1 : 0 };
}
