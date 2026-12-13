import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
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
  validateQualificationSigningPolicy,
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
    artifactWorker,
    signingPolicy,
  },
) {
  validateQualificationSigningPolicy(signingPolicy);
  if (
    !apiKey?.trim() ||
    typeof send !== "function" ||
    (workload === "m2" && (!artifactWorker?.preflight || !artifactWorker?.run))
  )
    throw new Error("Qualification execution dependencies are unavailable.");

  const slot = await prepareQualification(workload);
  const identity = {
    workload,
    sourceSha: readCleanSource(),
    operator,
    host,
    signingPolicy,
    credentialSha256: pilotSha256(apiKey),
  };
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
  await authority.verifySource(identity.sourceSha, signal);
  await authority.verifyProtection(approval.ruleset, signal);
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

  if (workload === "m2")
    await artifactWorker.preflight(slot, approval.localArtifact, signal);
  await recheck();
  const report = {
    assignment: "m6-j-001-la02-qualification",
    workload,
    sourceSha: identity.sourceSha,
    requestSha256: slot.requestSha256,
    approvalDigest,
    model: slot.profile.modelId,
    claimRef: slot.ref,
  };
  // Exclusive durable custody is checked before any remote claim. An intent
  // survives an ambiguous claim, a crash and a failed terminal report.
  await records.write(
    {
      ...report,
      runId: slot.intentId,
      status: "preclaim_intent",
      atUtc: new Date().toISOString(),
    },
    signal,
    { durable: true },
  );

  let submitted = false;
  let claimed = false;
  let providerRequestId;
  let receipt;
  let evidence;
  let worker;
  let pricing;
  let status = "stopped";
  let stage = "shared_claim_unconfirmed";
  let executionStarted;
  let executionDeadline = Infinity;
  let providerDeadline = Infinity;
  let providerStarted;
  let providerMs;
  const modelSettings = { apiKey, profile: slot.profile.id };

  function windowOpen() {
    const now = Date.now();
    return now >= approval.startsAtUtc && now < approval.endsAtUtc;
  }

  function checkSourceAndWindow({
    reserveMs = 0,
    monotonicDeadline = Infinity,
  } = {}) {
    const checkedSource = readCleanSource();
    const now = Date.now();
    if (
      checkedSource !== identity.sourceSha ||
      now < approval.startsAtUtc ||
      now + reserveMs >= approval.endsAtUtc ||
      performance.now() >= monotonicDeadline
    )
      throw new Error("Qualification source or execution window changed.");
  }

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
    active.throwIfAborted();
    if (!claimed)
      throw new Error("Qualification attempt claim is unavailable.");
    if (workload === "m2") {
      await authority.verifyProtection(approval.ruleset, active);
      await authority.verifySource(identity.sourceSha, active);
      await recheck();
    }
    if (submitted)
      throw new Error("Qualification request is already submitted.");
    // Check after synchronous Git work and immediately before network I/O:
    // a timer cannot fire while Git is blocking the JavaScript thread.
    checkSourceAndWindow({
      monotonicDeadline: Math.min(executionDeadline, providerDeadline),
    });
    active.throwIfAborted();
    stage = "provider_submission_unconfirmed";
    providerStarted = performance.now();
    submitted = true;
    const response = await send(url, { ...init, headers, signal: active });
    const identifier = response.headers.get("x-request-id");
    if (identifier && requestIdPattern.test(identifier))
      providerRequestId = identifier;
    if (!requestInScope(response, approval.scope)) {
      stage = "provider_response_scope_unconfirmed";
      throw new Error("Qualification response scope is unconfirmed.");
    }
    stage = "provider_response_received";
    return response;
  };

  const observePricing = (value) => {
    pricing = value;
  };
  function verifyResponse(result) {
    if (providerStarted !== undefined)
      providerMs = Math.ceil(performance.now() - providerStarted);
    receipt = {
      usage: result.usage,
      accounting: result.accounting,
      reportedServiceTier: pricing?.reportedServiceTier,
      cacheWriteTokens: pricing?.cacheWriteTokens,
    };
    if (
      !windowOpen() ||
      performance.now() >= Math.min(executionDeadline, providerDeadline)
    ) {
      if (providerStarted !== undefined) stage = "provider_deadline_exceeded";
      return false;
    }
    const verified =
      result.ok &&
      providerRequestId !== undefined &&
      pricing?.reportedServiceTier === "default" &&
      result.accounting?.pricingAttribution === "profile_rates" &&
      result.usage?.inputTokens === slot.exactInputTokens &&
      result.usage.outputTokens <= slot.outputTokenLimit &&
      Number.isFinite(result.usage.estimatedMicroUsd) &&
      result.usage.estimatedMicroUsd >= 0 &&
      result.usage.estimatedMicroUsd <= Number(slot.maximumUsd) * 1e6 &&
      (workload === "m1" ||
        (pricing.cacheWriteTokens === 0 &&
          result.usage.cachedInputTokens === 0));
    if (stage === "provider_response_received")
      stage = verified
        ? "provider_receipt_verified"
        : "provider_receipt_or_output_rejected";
    return verified;
  }

  try {
    const beforeCreate = () => {
      signal.throwIfAborted();
      checkSourceAndWindow({ reserveMs: slot.deadlineMs });
    };
    beforeCreate();
    const claimWindow = AbortSignal.timeout(
      Math.max(
        1,
        Math.min(0x7fffffff, approval.endsAtUtc - Date.now() - slot.deadlineMs),
      ),
    );
    await authority.claim(
      {
        workload,
        sourceSha: identity.sourceSha,
        protection: approval.ruleset,
        beforeCreate,
      },
      AbortSignal.any([signal, claimWindow]),
    );
    claimed = true;
    stage = "post_claim_admission";
    await authority.verifyProtection(approval.ruleset, signal);
    await authority.verifySource(identity.sourceSha, signal);
    await recheck();

    if (!windowOpen() || Date.now() + slot.deadlineMs >= approval.endsAtUtc)
      throw new Error("Qualification execution window has insufficient time.");
    executionStarted = performance.now();
    executionDeadline = executionStarted + slot.deadlineMs;
    const execution = AbortSignal.any([
      signal,
      AbortSignal.timeout(slot.deadlineMs),
    ]);
    stage = "workload_started";
    if (workload === "m1") {
      const model = openAiDiscoveryModel(
        modelSettings,
        transport,
        observePricing,
      );
      const result = await model.analyzeTurn(slot.context, execution);
      if (verifyResponse(result)) {
        stage = "discovery_application_unconfirmed";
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
              runId: slot.reportId,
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
          timeoutMs: slot.providerMs,
          outputTokens: slot.outputTokenLimit,
        },
        transport,
        observePricing,
      );
      const workerModel = {
        ...model,
        async generate(context, workerSignal, workerProviderAt = Infinity) {
          if (
            !isDeepStrictEqual(
              JSON.parse(context.json),
              JSON.parse(slot.context.json),
            )
          ) {
            stage = "artifact_fixture_mismatch";
            return {
              ok: false,
              code: "invalid_output",
              responseConfirmed: false,
            };
          }
          providerDeadline = Math.min(
            providerDeadline,
            workerProviderAt,
            performance.now() + slot.providerMs,
          );
          const result = await model.generate(slot.context, workerSignal);
          return verifyResponse(result)
            ? result
            : { ok: false, code: "invalid_output", responseConfirmed: false };
        },
      };
      const { artifacts, ...readback } = await artifactWorker.run(
        slot,
        workerModel,
        approval.localArtifact,
        execution,
      );
      worker = readback;
      if (
        readback.workerStatus === "worker_deadline_exceeded" ||
        readback.workerMs > slot.workerMs
      ) {
        stage = "artifact_worker_deadline_exceeded";
      } else if (artifacts && readback.workerStatus === "succeeded") {
        evidence = { artifacts };
      }
    }
    execution.throwIfAborted();
    if (submitted && evidence) {
      if (windowOpen() && performance.now() < executionDeadline) {
        stage = "ready_for_independent_adjudication";
        status = "awaiting_independent_adjudication";
      } else {
        stage = "workload_deadline_exceeded";
      }
    }
  } finally {
    // An ambiguous response may still have consumed the shared ref. Preserve
    // the fixed intent even if terminal retention fails. Unconfirmed claims
    // must not occupy the canonical report identifier.
    await records.write(
      {
        ...report,
        runId: claimed ? slot.reportId : randomUUID(),
        intentId: slot.intentId,
        status,
        stage,
        sharedClaimConfirmed: claimed,
        submissions: submitted ? 1 : 0,
        providerRequestId,
        receipt,
        evidence,
        worker,
        providerMs:
          providerMs ??
          (providerStarted === undefined
            ? undefined
            : Math.ceil(performance.now() - providerStarted)),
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
