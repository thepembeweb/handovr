import { openAiArtifactModel } from "../src/discovery/artifact-model-adapter.ts";
import {
  artifactKinds,
  prepareArtifactBatch,
} from "../src/discovery/artifact-preparation.ts";
import { comparisonFixtureRevision } from "../src/discovery/diagnostic-comparison.ts";
import { openAiDiscoveryModel } from "../src/discovery/model-adapter.ts";
import {
  applyComparisonProposal,
  buildQualityRecord,
} from "./discovery-evaluation.mjs";
import {
  pilotApprovalId,
  pilotAssignment,
  pilotRecordDigest,
  pilotRecords,
  verifyPilotApproval,
  verifyPilotReconciliation,
  verifyPilotWindow,
} from "./release-model-pilot-approval.mjs";
import { verifyPilotCostCsv } from "./release-model-pilot-csv.mjs";
import { prepareReleaseModelPilot } from "./release-model-pilot-fixtures.mjs";

const responsesUrl = "https://api.openai.com/v1/responses";
const requestIdPattern = /^req_[A-Za-z0-9_-]{1,128}$/u;

async function withDeadline(work, signal) {
  signal.throwIfAborted();
  let abort;
  const stopped = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    return await Promise.race([stopped, work()]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

async function evaluateSubmission(
  workload,
  slot,
  settings,
  transport,
  signal,
  evidenceIdentity,
) {
  const model =
    workload === "discovery"
      ? openAiDiscoveryModel(settings, transport)
      : openAiArtifactModel(
          {
            ...settings,
            timeoutMs: slot.deadlineMs,
            outputTokens: slot.outputTokenLimit,
          },
          transport,
        );
  const result =
    workload === "discovery"
      ? await model.analyzeTurn(slot.context, signal)
      : await model.generate(slot.context, signal);
  signal.throwIfAborted();
  const receipt = { usage: result.usage, accounting: result.accounting };
  if (
    !result.ok ||
    result.accounting?.pricingAttribution !== "profile_rates" ||
    result.usage?.inputTokens !== evidenceIdentity.exactInputTokens ||
    !Number.isFinite(result.usage?.estimatedMicroUsd) ||
    result.usage.estimatedMicroUsd < 0 ||
    result.usage.estimatedMicroUsd > slot.reserveMicroUsd
  )
    return { ...receipt, reason: "unverified_response" };

  if (workload === "artifact") {
    const batch = prepareArtifactBatch(
      slot.source,
      result.proposal,
      new Date().toISOString(),
      model.modelId,
    );
    if (!batch.ok || batch.value.length !== artifactKinds.length)
      return { ...receipt, reason: "application_rejected" };
    return { ...receipt, evidence: { artifacts: batch.value } };
  }
  const evaluation = await applyComparisonProposal(
    slot.fixture,
    result.value,
    model.modelId,
    signal,
  );
  const applied = evaluation.application;
  if (!applied.committed || ["failure", "cancelled"].includes(applied.outcome))
    return { ...receipt, reason: "application_rejected" };
  return {
    ...receipt,
    evidence: buildQualityRecord(
      {
        ...evidenceIdentity,
        fixtureRevision: comparisonFixtureRevision,
        scenario: slot.fixture.scenario.id,
        turn: slot.fixture.turn,
        promptVersion: slot.promptVersion,
        modelProfileId: slot.profile.id,
      },
      slot.fixture,
      result.value,
      evaluation,
    ),
  };
}

export async function runReleasePilotSlot(
  { workload, apiKey, signal },
  { send, authority, records, readCleanSource, operator, host },
) {
  if (workload !== "discovery" && workload !== "artifact")
    throw new Error("Select a single release pilot slot.");
  if (
    typeof send !== "function" ||
    typeof authority?.claim !== "function" ||
    typeof authority.verifyProtection !== "function" ||
    !apiKey?.trim()
  )
    throw new Error(
      "Pilot requires the designated project credential and transport.",
    );
  signal.throwIfAborted();
  const sourceSha = readCleanSource();
  const slots = await prepareReleaseModelPilot();
  const slot = slots[workload];
  const ids = pilotRecords[workload];

  await records.prepare(signal);
  const rawApproval = await records.readApproval(pilotApprovalId, signal);
  const approval = verifyPilotApproval(rawApproval, {
    sourceSha,
    operator,
    host,
    slots,
  });
  const approvalSha256 = pilotRecordDigest(rawApproval);
  const planSha256 = pilotRecordDigest({
    sourceSha,
    operator,
    host,
    scope: approval.scope,
    rulesetId: approval.sharedAuthority.rulesetId,
    rulesetUpdatedAtUtc: approval.sharedAuthority.rulesetUpdatedAtUtc,
    slots: rawApproval.slots,
  });

  async function verifyCurrentEvidence({ verifyRuleset = false } = {}) {
    signal.throwIfAborted();
    const [current, reconciliation] = await Promise.all([
      records.readApproval(pilotApprovalId, signal),
      records.readReconciliation(approval.reconciliationRef, signal),
    ]);
    if (pilotRecordDigest(current) !== approvalSha256)
      throw new Error("Pilot owner approval was withdrawn or changed.");
    const reviewed = verifyPilotReconciliation(reconciliation, approval);
    verifyPilotCostCsv(
      await records.readCostExport(reviewed.archiveRef, signal),
      reviewed,
    );
    if (verifyRuleset)
      await authority.verifyProtection(approval.sharedAuthority, signal);
    // Read authorization again after hashing the archive, immediately before
    // admission. Replacing or withdrawing either record stops the slot.
    const [lastApproval, lastReconciliation] = await Promise.all([
      records.readApproval(pilotApprovalId, signal),
      records.readReconciliation(approval.reconciliationRef, signal),
    ]);
    if (
      pilotRecordDigest(lastApproval) !== approvalSha256 ||
      pilotRecordDigest(lastReconciliation) !== approval.reconciliationSha256 ||
      readCleanSource() !== sourceSha
    )
      throw new Error(
        "Pilot approval, reconciliation, or clean source changed.",
      );
    verifyPilotWindow(approval, reviewed, slot, Date.now());
    signal.throwIfAborted();
    return reviewed;
  }

  if (workload === "artifact") {
    const previous = await records.readReconciliation(
      pilotRecords.discovery.report,
      signal,
    );
    if (
      previous?.assignment !== pilotAssignment ||
      previous.runId !== pilotRecords.discovery.report ||
      previous.workload !== "discovery" ||
      previous.planSha256 !== planSha256 ||
      previous.outcome !== "accepted" ||
      previous.requests !== 1
    )
      throw new Error(
        "Pilot artifacts require the accepted discovery result for the same plan.",
      );
  }
  await verifyCurrentEvidence();
  const identity = {
    assignment: pilotAssignment,
    workload,
    sourceSha,
    planSha256,
    approvalSha256,
    requestSha256: slot.requestSha256,
    profile: slot.profile.id,
    model: slot.profile.modelId,
  };
  // The local record preserves evidence on the operator host. Only the
  // shared claim below can authorize a model attempt across recoveries or hosts.
  await records.write(
    {
      runId: ids.marker,
      ...identity,
      status: "consumed",
      atUtc: new Date().toISOString(),
    },
    signal,
    { durable: true },
  );

  let requests = 0;
  let providerRequestId;
  let outcome = "stopped";
  let reason = "admission_unavailable";
  let receipt;
  try {
    await verifyCurrentEvidence();
    reason = "shared_claim_unconfirmed";
    await authority.claim(
      {
        workload,
        sourceSha,
        protection: approval.sharedAuthority,
      },
      signal,
    );
    reason = "admission_unavailable";
    const reviewed = await verifyCurrentEvidence({ verifyRuleset: true });
    const deadline = AbortSignal.timeout(slot.deadlineMs);
    const execution = AbortSignal.any([deadline, signal]);
    const start = performance.now();
    const evidenceIdentity = {
      ...identity,
      runId: ids.evidence,
      exactInputTokens: approval.slots[workload].exactInputTokens,
    };
    const transport = async (url, init) => {
      execution.throwIfAborted();
      verifyPilotWindow(approval, reviewed, slot, Date.now());
      if (
        requests !== 0 ||
        url !== responsesUrl ||
        init?.method !== "POST" ||
        init.redirect !== "error" ||
        init.body !== slot.body
      )
        throw new Error(
          "Pilot transport refused a repeated or unapproved request.",
        );
      const headers = new Headers(init.headers);
      headers.set("OpenAI-Organization", approval.scope.organization);
      headers.set("OpenAI-Project", approval.scope.project);
      requests = 1;
      const response = await send(url, {
        ...init,
        headers,
        signal: AbortSignal.any([execution, init.signal]),
      });
      const identifier = response.headers.get("x-request-id");
      if (identifier && requestIdPattern.test(identifier))
        providerRequestId = identifier;
      return response;
    };
    reason = "submission_unconfirmed";
    await withDeadline(async () => {
      const evaluated = await evaluateSubmission(
        workload,
        slot,
        { apiKey, profile: slot.profile.id },
        transport,
        execution,
        evidenceIdentity,
      );
      const { evidence, reason: rejection, ...accounting } = evaluated;
      receipt = accounting;
      if (rejection) {
        reason = rejection;
        return;
      }
      await records.write({ ...evidence, ...evidenceIdentity }, execution, {
        durable: true,
      });
      execution.throwIfAborted();
      if (performance.now() - start >= slot.deadlineMs)
        throw new Error("Pilot evidence missed the deadline.");
      reason = "verified";
      outcome = "accepted";
    }, execution);
  } catch {
    // A confirmed shared claim stays consumed. An uncertain claim also
    // blocks transport. Do not update, remove, or retry the shared claim.
  }

  const report = {
    runId: ids.report,
    ...identity,
    outcome,
    reason,
    requests,
    retries: 0,
    evidenceRef: outcome === "accepted" ? ids.evidence : null,
    ...(receipt ?? {}),
  };
  await records.write(
    { ...report, ...(providerRequestId && { providerRequestId }) },
    undefined,
    { durable: true },
  );
  return {
    workload,
    outcome,
    reason,
    requests,
    retries: 0,
    exitCode: outcome === "accepted" ? 0 : 1,
  };
}
