import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { hostname, userInfo } from "node:os";
import {
  nanoDiscoveryProfile,
  nanoOpenAiModel,
  resolveOpenAiProfile,
} from "@handovr/contracts";
import {
  discoveryContextLimits,
  discoveryPromptVersion,
} from "@handovr/discovery/runtime";
import { z } from "zod";
import {
  comparisonFixtureRevision,
  comparisonGoldRubric,
} from "../src/discovery/diagnostic-comparison.ts";
import {
  diagnosticDeadlineMs,
  runDiscoveryDiagnostic,
  selectDiscoveryDiagnostic,
} from "../src/discovery/diagnostic.ts";
import { discoveryRequestBody } from "../src/discovery/model-adapter.ts";
import {
  applyComparisonProposal,
  prepareComparisonFixture,
} from "./discovery-evaluation.mjs";
import {
  acceptanceCeiling,
  evidenceDate,
  evidenceRef,
  financialEvidenceRef,
  minimumHeldReserves,
  sourceCommitSha,
  sourceProjectScope,
  verifyReconciliation,
} from "./discovery-nano-reconciliation.mjs";
import {
  approvedSnapshotPolicyAmendment,
  approvedSnapshotPolicyMerge,
  snapshotApprovalFields,
  snapshotBaselineRecordId,
  snapshotPolicyStatusRecordId,
  snapshotRecordSha256,
  verifySnapshotApproval,
  verifySnapshotBaseline,
  verifySnapshotHistory,
  verifySnapshotPolicyStatus,
  verifySnapshotWindow,
} from "./discovery-nano-snapshot-policy.mjs";
import { qualityRecordStorage } from "./discovery-quality-storage.mjs";
import { countLocalTokens } from "./discovery-tokenizer.mjs";
import { usdNano } from "./financial-decimal.mjs";

export const nanoApprovalRecordId = "a7f2be75-53f4-4d55-837d-8f64a6355d81";
const executionId = "624e08ed-93ed-48b0-83fd-69d391a08f01";
// These records belong to the fixed execution above and never grant admission.
const reconciliationId = "92278552-9c64-46ad-8c2a-461e6b47b011";
const reconciliationFailureId = "ceccad6f-7223-4c4f-b022-bccd133d045b";
const fixture = { scenario: "complete-process", turn: 1, prompt: "control" };
const applicationDeadlineMs = 6500;
const envelopeSha =
  "60eaab9fc5033cbc9048ff75c45ec423da98216ce30075984d2e4e1e1fc1e66a";
const maximumUsd = "0.006000000";
const estimateUsd = "0.004750000";
const inputTokenBudget = 10_000;
const framingTokenAllowance = 1_000;
const financeFreshnessMs = 24 * 60 * 60 * 1000;
const approvalFields = {
  runId: z.literal(nanoApprovalRecordId),
  assignment: z.literal("M6-G-LA01"),
  ownerApprovalRef: evidenceRef,
  reconciliationRef: financialEvidenceRef,
  sourceProjectScope,
  restrictedEvidenceApproved: z.literal(true),
  projectAccessVerified: z.literal(true),
  noPendingScreen: z.literal(true),
  operator: evidenceRef,
  observer: evidenceRef,
  host: evidenceRef,
  sourceSha: sourceCommitSha,
  profile: z.literal(nanoDiscoveryProfile),
  model: z.literal(nanoOpenAiModel),
  scenario: z.literal(fixture.scenario),
  turn: z.literal(1),
  envelopeSha: z.literal(envelopeSha),
  billingBasis: z.literal("global-standard"),
  pricingVerifiedAt: evidenceDate,
  pricingEvidenceRef: evidenceRef,
  reconciledAt: evidenceDate,
  approvedAt: evidenceDate,
  observationWindowMs: z.number().int().min(1).max(diagnosticDeadlineMs),
  maximumRequests: z.literal(1),
  maximumUsd: z.literal(maximumUsd).pipe(usdNano),
  verifiedEstimateUsd: z.literal(estimateUsd).pipe(usdNano),
  postedUsd: usdNano,
  heldReservesUsd: usdNano,
};
const approvalSchema = z.union([
  z
    .object({
      ...approvalFields,
      postedDataCutoff: evidenceDate,
      remainingUsd: usdNano,
    })
    .strict(),
  z
    .object({
      ...approvalFields,
      ...snapshotApprovalFields,
    })
    .strict(),
]);

function parseApproval(raw, { sourceSha, operator, host }) {
  const checked = approvalSchema.safeParse(raw);
  if (!checked.success)
    throw new Error(
      "Nano requires a complete restricted owner approval and financial preflight.",
    );
  const a = checked.data;
  if (a.sourceSha !== sourceSha || a.operator !== operator || a.host !== host)
    throw new Error(
      "Nano approval must match the clean source and designated operator host.",
    );
  if (a.observer.toLowerCase() === operator.toLowerCase())
    throw new Error("Nano requires an independent observer.");
  return a;
}

function verifyApprovalFinance(a, now, policyAuthority) {
  if (
    a.pricingVerifiedAt < now - financeFreshnessMs ||
    a.reconciledAt > a.approvedAt ||
    a.pricingVerifiedAt > a.approvedAt ||
    a.approvedAt > now ||
    a.heldReservesUsd < minimumHeldReserves
  )
    throw new Error(
      "Nano requires fresh pricing and a reconciled allowance including all held reserves.",
    );

  if ("reconciliationMode" in a) {
    verifySnapshotApproval(a, policyAuthority, now);
    return;
  }

  if (
    a.postedDataCutoff < now - financeFreshnessMs ||
    a.postedDataCutoff > a.reconciledAt ||
    a.remainingUsd !== acceptanceCeiling - a.postedUsd - a.heldReservesUsd ||
    a.remainingUsd < a.maximumUsd
  )
    throw new Error(
      "Nano requires fresh pricing and a reconciled allowance including all held reserves.",
    );
}

function assertEnvelope(body) {
  if (
    typeof body !== "string" ||
    Buffer.byteLength(body) !== 7879 ||
    createHash("sha256").update(body).digest("hex") !== envelopeSha
  )
    throw new Error("Nano request differs from the exact approved envelope.");
}

function screenAccounting(report) {
  const { usage, pricing, responseAccounting } = report;
  const reasons = [];
  if (!report.providerCompleted)
    reasons.push("provider_completion_unconfirmed");
  if (responseAccounting?.modelIdentity !== "exact_match")
    reasons.push("identity_unverified");
  if (usage.state !== "known")
    reasons.push(usage.state === "invalid" ? "usage_invalid" : "usage_absent");
  if (pricing?.serviceTierEvidence !== "reported_compatible")
    reasons.push("compatible_service_tier_unverified");
  for (const reason of pricing?.reasons ?? []) {
    if (
      reason === "cache_write_pricing_unresolved" ||
      reason === "cache_write_evidence_missing"
    )
      reasons.push(reason);
  }
  if (usage.state === "known" && usage.inputTokens > inputTokenBudget)
    reasons.push("approved_input_budget_exceeded");
  if (!reasons.length && pricing?.confidence !== "reported_compatible_rates")
    reasons.push("profile_rates_unverified");
  const attribution = reasons.length ? "unresolved" : "profile_rates";
  const { estimatedMicroUsd, ...counts } = usage;
  return {
    responseAccounting: responseAccounting && {
      ...responseAccounting,
      pricingAttribution: attribution,
    },
    pricing: {
      attribution,
      ...(pricing && {
        serviceTierEvidence: pricing.serviceTierEvidence,
        reportedServiceTier: pricing.reportedServiceTier,
        cacheWriteTokens: pricing.cacheWriteTokens,
        cacheWriteLifetimes: pricing.cacheWriteLifetimes,
      }),
      reasons,
    },
    usage:
      usage.state !== "known"
        ? usage
        : {
            ...counts,
            totalTokens: usage.inputTokens + usage.outputTokens,
            ...(attribution === "profile_rates" && { estimatedMicroUsd }),
          },
  };
}

function nanoGit(args) {
  return execFileSync("git", ["--no-replace-objects", ...args], {
    cwd: fileURLToPath(new URL("../../../", import.meta.url)),
    env: Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !/^GIT_/iu.test(key)),
    ),
    encoding: "utf8",
    timeout: 1500,
    stdio: ["ignore", "pipe", "ignore"],
  });
}

function readCleanNanoSource() {
  if (nanoGit(["status", "--porcelain=v1", "--untracked-files=all"]))
    throw new Error("The Nano screen requires a clean exact source SHA.");
  return nanoGit(["rev-parse", "HEAD"]).trim();
}

function readVerifiedSnapshotPolicyAuthority(sourceSha) {
  const original = approvedSnapshotPolicyMerge;
  const amendment = approvedSnapshotPolicyAmendment;
  try {
    nanoGit(["merge-base", "--is-ancestor", original.sha, sourceSha]);
    nanoGit(["merge-base", "--is-ancestor", amendment.sha, sourceSha]);
    return { original, amendment };
  } catch {
    return null;
  }
}

export async function runNanoScreen(
  { args, apiKey, signal },
  {
    transport,
    tokenize = countLocalTokens,
    prepareFixture = prepareComparisonFixture,
    storage,
    readCleanSource = readCleanNanoSource,
    readSnapshotPolicyAuthority = readVerifiedSnapshotPolicyAuthority,
  } = {},
) {
  if (
    !transport &&
    (storage ||
      tokenize !== countLocalTokens ||
      prepareFixture !== prepareComparisonFixture ||
      readCleanSource !== readCleanNanoSource ||
      readSnapshotPolicyAuthority !== readVerifiedSnapshotPolicyAuthority)
  )
    throw new Error("Nano test dependencies require an injected transport.");
  if (process.env.CI || process.env.GITHUB_ACTIONS)
    throw new Error("The Nano screen requires an operator outside CI.");
  if (selectDiscoveryDiagnostic(args).mode !== "nano_one_request_screen")
    throw new Error("Use the Nano screen's explicit invocation.");
  const sourceSha = sourceCommitSha.parse(readCleanSource());
  const profile = resolveOpenAiProfile("discovery", nanoDiscoveryProfile);
  if (
    profile.id !== nanoDiscoveryProfile ||
    profile.modelId !== nanoOpenAiModel ||
    profile.model.snapshot !== nanoOpenAiModel ||
    profile.acceptance !== "evaluation_only" ||
    profile.reasoningEffort !== "none" ||
    discoveryPromptVersion !== "business-process-analysis-v3" ||
    discoveryContextLimits.outputTokens !== 2200 ||
    profile.model.pricing.uncachedInputPerMillion !== 0.2 ||
    profile.model.pricing.cachedInputPerMillion !== 0.02 ||
    profile.model.pricing.outputPerMillion !== 1.25 ||
    !profile.model.lifecycle.shutdownDate ||
    profile.model.lifecycle.shutdownDate <=
      new Date().toISOString().slice(0, 10)
  )
    throw new Error(
      "The Nano screen model, pricing or workload contract has changed.",
    );
  if (!apiKey.trim())
    throw new Error(
      "Nano requires the approved project key in the environment.",
    );
  signal.throwIfAborted();
  const osUser = userInfo();
  // One protected slot per designated operator host, independent of checkout.
  const records = storage ?? qualityRecordStorage({ root: osUser.homedir });
  await records.prepare(signal);
  let rawApproval;
  try {
    rawApproval = await records.readApproval(nanoApprovalRecordId, signal);
  } catch {
    throw new Error("Nano requires the restricted approval deposit.");
  }
  const approval = parseApproval(rawApproval, {
    sourceSha,
    operator: osUser.username,
    host: hostname(),
  });
  const usesSnapshot = "reconciliationMode" in approval;
  const policyAuthority = usesSnapshot
    ? readSnapshotPolicyAuthority(sourceSha)
    : null;
  verifyApprovalFinance(approval, Date.now(), policyAuthority);

  async function readReconciliation(ref) {
    try {
      return await records.readReconciliation(ref, signal);
    } catch {
      throw new Error("Nano requires the restricted reconciliation record.");
    }
  }

  async function hashCostExport(ref) {
    try {
      return await records.hashCostExport(ref, signal);
    } catch {
      throw new Error(
        "Nano requires the protected original Cost export archive.",
      );
    }
  }

  async function readCurrentPolicyStatus(readSignal) {
    try {
      return await records.readReconciliation(
        snapshotPolicyStatusRecordId,
        readSignal,
      );
    } catch {
      throw new Error("Nano could not verify current policy authorization.");
    }
  }

  let snapshotHistory;
  let baseline;
  const approvalDigest = usesSnapshot
    ? snapshotRecordSha256(rawApproval)
    : null;
  if (usesSnapshot) {
    const [rawBaseline, status] = await Promise.all([
      readReconciliation(snapshotBaselineRecordId),
      readCurrentPolicyStatus(signal),
    ]);
    baseline = verifySnapshotBaseline(rawBaseline, approval);
    verifySnapshotPolicyStatus(status, approval, baseline, Date.now());
    snapshotHistory = await verifySnapshotHistory(approval, baseline, {
      readReconciliation,
      hashCostExport,
    });
  } else {
    verifyReconciliation(
      await readReconciliation(approval.reconciliationRef),
      approval,
    );
  }

  async function verifyCurrentSnapshotAuthorization(admissionSignal) {
    const [currentApproval, status] = await Promise.all([
      records
        .readApproval(nanoApprovalRecordId, admissionSignal)
        .catch(() => null),
      readCurrentPolicyStatus(admissionSignal),
    ]);
    if (
      !currentApproval ||
      snapshotRecordSha256(currentApproval) !== approvalDigest
    )
      throw new Error(
        "Nano screening approval is unavailable, withdrawn, or changed.",
      );
    verifySnapshotPolicyStatus(status, approval, baseline, Date.now());
  }

  function verifyCurrentFinance() {
    const now = Date.now();
    verifyApprovalFinance(approval, now, policyAuthority);
    if (snapshotHistory) verifySnapshotWindow(snapshotHistory, now);
  }

  if (snapshotHistory) verifyCurrentFinance();
  const prepared = await prepareFixture(fixture);
  if (
    prepared.scenario.id !== fixture.scenario ||
    prepared.turn !== fixture.turn
  )
    throw new Error("Nano requires the pinned supplier fixture and turn.");
  const body = discoveryRequestBody(prepared.context, nanoDiscoveryProfile);
  assertEnvelope(body);
  const inputTokens = tokenize([body])?.counts[0];
  if (
    !Number.isInteger(inputTokens) ||
    inputTokens < 1 ||
    inputTokens + framingTokenAllowance > inputTokenBudget
  )
    throw new Error(
      "The local tokenizer must confirm the approved padded input budget.",
    );
  if (readCleanSource() !== sourceSha)
    throw new Error("Source changed during Nano preflight.");
  if (snapshotHistory) await verifyCurrentSnapshotAuthorization(signal);
  verifyCurrentFinance();
  signal.throwIfAborted();
  // The fixed exclusive file is consumed before any request. Never remove it,
  // including when interruption leaves transport disposition unknown.
  await records.write(
    {
      runId: executionId,
      sourceSha,
      requestSha256: envelopeSha,
      claimedAt: new Date().toISOString(),
      state: "consumed",
    },
    signal,
    { durable: true },
  );

  if (readCleanSource() !== sourceSha)
    throw new Error("Source changed before the authorized Nano submission.");
  verifyCurrentFinance();
  const startedAt = performance.now();
  let serializedAt = null;
  let submittedAt = null;
  let providerRequestId;
  let observing = true;
  let proposal;
  let lateReceipt;
  let terminalDisposition;
  let reconciliationStarted = false;

  function reconcileLateReceipt() {
    if (
      terminalDisposition !== "unconfirmed" ||
      !lateReceipt ||
      reconciliationStarted
    )
      return;
    reconciliationStarted = true;
    const { id, observedAt } = lateReceipt;
    const metadata = {
      schemaVersion: 1,
      executionId,
      requestSha256: envelopeSha,
      sourceSha,
      model: nanoOpenAiModel,
      observedAt,
      originalTransportDisposition: terminalDisposition,
    };
    // Observe the original transport only. This work starts when both the
    // terminal write has settled and late headers are available. The runner
    // waits for neither late headers nor this write.
    void (async () => {
      try {
        await records.write(
          {
            runId: reconciliationId,
            ...metadata,
            providerRequestId: id,
            reconciliationStatus: "identifier_observed",
          },
          undefined,
          { durable: true },
        );
      } catch {
        await records.write(
          {
            runId: reconciliationFailureId,
            ...metadata,
            reconciliationStatus: "identifier_retention_unconfirmed",
          },
          undefined,
          { durable: true },
        );
        console.error(
          "Late Nano identifier retention is unconfirmed. See the restricted reconciliation failure record.",
        );
      }
    })().catch(() => {
      console.error(
        "Late Nano identifier retention is unconfirmed. Restricted reconciliation failure evidence could not be persisted.",
      );
    });
  }
  const report = await runDiscoveryDiagnostic({
    apiKey,
    profile: nanoDiscoveryProfile,
    signal,
    sourceSha,
    nanoScreen: {
      startedAt,
      observationWindowMs: approval.observationWindowMs,
    },
    prepare: () => prepared.context,
    observeValidatedProposal(value) {
      proposal = value;
    },
    async transport(url, request) {
      if (
        submittedAt !== null ||
        url !== "https://api.openai.com/v1/responses" ||
        request?.method !== "POST" ||
        request.redirect !== "error"
      )
        throw new Error(
          "Nano transport refused unexpected or repeated submission.",
        );
      serializedAt = performance.now();
      assertEnvelope(request.body);
      request.signal.throwIfAborted();
      if (snapshotHistory)
        await verifyCurrentSnapshotAuthorization(request.signal);
      request.signal.throwIfAborted();
      if (performance.now() >= startedAt + approval.observationWindowMs)
        throw new Error("Nano observation window has expired.");
      if (submittedAt !== null)
        throw new Error("Nano transport refused repeated submission.");
      if (snapshotHistory) verifyCurrentFinance();
      submittedAt = performance.now();
      const response = await (transport ?? fetch)(url, request);
      const id = response.headers.get("x-request-id");
      if (/^req_[a-zA-Z0-9]{1,100}$/u.test(id ?? "")) {
        if (
          observing &&
          !request.signal.aborted &&
          performance.now() < startedAt + approval.observationWindowMs
        ) {
          providerRequestId = id;
        } else {
          lateReceipt = { id, observedAt: new Date().toISOString() };
          reconcileLateReceipt();
        }
      }
      return response;
    },
  });
  observing = false;
  let application = null;
  let applicationCompletedAt = null;
  if (proposal && !signal.aborted) {
    try {
      const result = await applyComparisonProposal(
        prepared,
        proposal,
        nanoOpenAiModel,
        signal,
      );
      const { outcome, reason, qualification, committed } = result.application;
      application = { outcome, reason, qualification, committed };
    } catch {
      application = {
        outcome: "failure",
        reason: "synthetic_application_failed",
        qualification: null,
        committed: false,
      };
    }
    applicationCompletedAt = performance.now();
  }

  const observedAt = (stage) => {
    const event = report.observations.find(({ event }) => event === stage);
    return event ? startedAt + event.elapsedMs : null;
  };
  const milestonesMsSinceProcessStart = {
    processStart: 0,
    modelDeadlineStart: startedAt,
    requestSerialized: serializedAt,
    httpSubmitted: submittedAt,
    headersReceived: observedAt("http_headers"),
    firstNonemptyBodyChunk: observedAt("http_body_started"),
    bodyCompleted: observedAt("http_body_completed"),
    providerCompletionConfirmed: report.providerCompleted
      ? observedAt("response_parsed")
      : null,
    strictSchemaChecked: observedAt("proposal_schema_checked"),
    deterministicApplicationCompleted: applicationCompletedAt,
  };
  const schemaAt = milestonesMsSinceProcessStart.strictSchemaChecked;
  const deadlinePassed =
    report.outcome === "ok" &&
    schemaAt !== null &&
    schemaAt - startedAt <= applicationDeadlineMs;
  const accounting = screenAccounting(report);
  const redacted = {
    ...report,
    ...accounting,
    mode: transport ? "scripted_transport" : "authorized_live_provider",
    executionId,
    deadlineMs: approval.observationWindowMs,
    applicationDeadlineMs,
    applicationDeadline: deadlinePassed ? "pass" : "fail",
    milestonesMsSinceProcessStart,
    turn: fixture.turn,
    fixtureRevision: comparisonGoldRubric,
    fixtureDigest: comparisonFixtureRevision,
    requestSha256: envelopeSha,
    maximumUsd,
    localEnvelopeTokens: inputTokens,
    framingTokenAllowance,
    fallbackCount: 0,
    transportSubmissions: Number(submittedAt !== null),
    transportEntered: submittedAt !== null,
    transportDisposition:
      submittedAt === null
        ? "not_submitted"
        : report.providerCompleted
          ? "completed"
          : "unconfirmed",
    application,
  };
  // Keep the provider request identifier restricted and flush the result even
  // when the observation was cancelled.
  try {
    await records.write(
      { ...redacted, ...(providerRequestId && { providerRequestId }) },
      undefined,
      { durable: true },
    );
  } finally {
    terminalDisposition = redacted.transportDisposition;
    reconcileLateReceipt();
  }
  const passed =
    deadlinePassed &&
    accounting.pricing.attribution === "profile_rates" &&
    application?.committed &&
    !["failure", "cancelled"].includes(application.outcome);
  return { report: redacted, exitCode: passed ? 0 : 1 };
}
