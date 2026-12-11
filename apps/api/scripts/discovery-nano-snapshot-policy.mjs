import { createHash } from "node:crypto";
import { z } from "zod";
import {
  acceptanceCeiling,
  evidenceDate,
  evidenceRef,
  financialEvidenceRef,
  minimumHeldReserves,
  reconciliationEvidenceFields,
  sha256Digest,
  sourceCommitSha,
} from "./discovery-nano-reconciliation.mjs";
import { parseUsdNano, usdNano } from "./financial-decimal.mjs";

const dayMs = 24 * 60 * 60 * 1000;
const snapshotFreshnessHours = 24;
const snapshotFreshnessMs = snapshotFreshnessHours * 60 * 60 * 1000;
const windowDays = 7;
const policyDurationMs = 7 * dayMs;
const dailyLimitUsd = "0.010000000";
const exposureReserve = parseUsdNano(dailyLimitUsd) * BigInt(windowDays);
const policyVersion = "M6-G-LA01-OWNER-R02";
const policyApprovalRef = "https://github.com/thepembeweb/handovr/pull/33";
const lastKnownVisibleUsd = parseUsdNano("0.004476235");
const lastKnownReportingStart = Date.parse("2026-12-01T00:00:00Z");
const lastKnownPopulatedBucketEnd = Date.parse("2026-12-11T00:00:00Z");

export const snapshotReconciliationMode =
  "owner_approved_snapshot_with_exposure_reserve";

// Pin the independently verified GitHub PR #33 merge SHA and mergedAt here
// before accepting this implementation. An unmerged PR has no activation pin.
/** @type {{sha: string, mergedAt: string} | null} */
export const approvedSnapshotPolicyMerge = null;

const policyIdentity = {
  reconciliationMode: z.literal(snapshotReconciliationMode),
  policyVersion: z.literal(policyVersion),
  ownerPolicyApprovalRef: z.literal(policyApprovalRef),
  policyMergeSha: sourceCommitSha,
  policyEffectiveAt: evidenceDate,
  residualReportingRiskAcknowledged: z.literal(true),
};

const mergeEvidence = z
  .object({
    sha: sourceCommitSha,
    mergedAt: evidenceDate,
  })
  .strict();

export const snapshotApprovalFields = {
  ...policyIdentity,
  dailyUnpostedExposureLimitUsd: z.literal(dailyLimitUsd).pipe(usdNano),
  postingExposureWindowDays: z.literal(windowDays),
  snapshotFreshnessHours: z.literal(snapshotFreshnessHours),
  delayedPostingExposureReserveUsd: usdNano,
  remainingAfterReservationsUsd: usdNano,
  reportingPeriodStart: evidenceDate,
  initialReconciliationRef: financialEvidenceRef,
  snapshotBindings: z
    .array(
      z
        .object({
          reconciliationRef: financialEvidenceRef,
          sourceExportSha256: sha256Digest,
          reconciliationSha256: sha256Digest,
        })
        .strict(),
    )
    .nonempty(),
};

const snapshotEvidence = z
  .object({
    ...reconciliationEvidenceFields,
    ...policyIdentity,
    initialReconciliationRef: financialEvidenceRef,
    previousReconciliationRef: financialEvidenceRef.nullable(),
    reconciledAt: evidenceDate,
    exportRequestedAt: evidenceDate.nullable(),
    cutoffStatus: z.literal("unavailable"),
    providerPostingCutoff: z.null(),
    postingCutoffEvidence: z.null(),
    delayedPostingStatus: z.literal("unresolved"),
    exposureEvidenceRef: evidenceRef,
    knownHeldUnpostedUsd: usdNano,
    knownAdditionalUnpostedUsd: usdNano,
    otherUnreservedCommitmentsUsd: usdNano,
  })
  .strict();

// Hash the restricted JSON record as read, separately from the original Cost export.
export function snapshotRecordSha256(record) {
  return createHash("sha256").update(JSON.stringify(record)).digest("hex");
}

export function verifySnapshotApproval(approval, verifiedMerge, now) {
  const merge = mergeEvidence.safeParse(verifiedMerge);
  if (
    !merge.success ||
    merge.data.sha !== approval.policyMergeSha ||
    merge.data.mergedAt !== approval.policyEffectiveAt ||
    approval.reconciledAt < approval.policyEffectiveAt ||
    now < approval.policyEffectiveAt ||
    now >= approval.policyEffectiveAt + policyDurationMs ||
    approval.ownerApprovalRef === policyApprovalRef
  )
    throw new Error(
      "Nano requires the active, verified PR #33 policy and a separate screening approval.",
    );

  const remaining =
    acceptanceCeiling -
    approval.postedUsd -
    approval.heldReservesUsd -
    exposureReserve -
    approval.maximumUsd;
  if (
    approval.delayedPostingExposureReserveUsd !== exposureReserve ||
    remaining < 0n ||
    approval.remainingAfterReservationsUsd !== remaining
  )
    throw new Error(
      "Nano requires exact reservations within the approved snapshot allowance.",
    );
}

function analyzeSnapshot(raw, binding, approval, previous) {
  const parsed = snapshotEvidence.safeParse(raw);
  if (!parsed.success)
    throw new Error("Nano requires complete restricted snapshot evidence.");
  const evidence = parsed.data;
  const scope = approval.sourceProjectScope;
  const observedAt = evidence.exportGeneratedAt ?? evidence.exportRequestedAt;
  if (
    evidence.runId !== binding.reconciliationRef ||
    evidence.sourceExportSha256 !== binding.sourceExportSha256 ||
    snapshotRecordSha256(raw) !== binding.reconciliationSha256 ||
    evidence.sourceProjectScope.organizationId !== scope.organizationId ||
    evidence.sourceProjectScope.projectId !== scope.projectId ||
    evidence.policyMergeSha !== approval.policyMergeSha ||
    evidence.policyEffectiveAt !== approval.policyEffectiveAt ||
    evidence.initialReconciliationRef !== approval.initialReconciliationRef ||
    evidence.previousReconciliationRef !== (previous?.evidence.runId ?? null) ||
    evidence.reportingPeriodStart !== approval.reportingPeriodStart ||
    evidence.reportingPeriodStart > lastKnownReportingStart ||
    evidence.reportingPeriodStart % dayMs !== 0 ||
    observedAt === null ||
    observedAt < evidence.reportingPeriodStart ||
    observedAt > evidence.downloadedAt ||
    (evidence.exportRequestedAt !== null &&
      evidence.exportRequestedAt > evidence.downloadedAt) ||
    evidence.downloadedAt > evidence.reconciledAt ||
    evidence.reconciledAt < approval.policyEffectiveAt ||
    evidence.reconciledAt > approval.reconciledAt ||
    evidence.reconciledAt - observedAt > snapshotFreshnessMs ||
    evidence.reportingPeriodEnd !==
      Math.floor(observedAt / dayMs) * dayMs + dayMs ||
    (previous &&
      (observedAt <= previous.observedAt ||
        evidence.reconciledAt <= previous.evidence.reconciledAt ||
        evidence.reportingPeriodEnd < previous.evidence.reportingPeriodEnd))
  )
    throw new Error(
      "Nano requires a matching, fresh and ordered Handovr snapshot history.",
    );

  if (
    evidence.heldReservesUsd <
      (previous?.evidence.heldReservesUsd ?? minimumHeldReserves) ||
    evidence.knownHeldUnpostedUsd > evidence.heldReservesUsd ||
    evidence.otherUnreservedCommitmentsUsd !== 0n
  )
    throw new Error(
      "Nano requires preservation of all held reserves and accounting for known commitments.",
    );

  const rows = new Map();
  let posted = 0n;
  let retainedPosted = 0n;
  let lastBucketEnd = null;
  for (const row of evidence.costRows) {
    const key = JSON.stringify([row.bucketEnd, row.lineItem]);
    if (
      row.projectId !== scope.projectId ||
      row.organizationId !== scope.organizationId ||
      row.bucketEnd % dayMs !== 0 ||
      row.bucketEnd <= evidence.reportingPeriodStart ||
      row.bucketEnd > evidence.reportingPeriodEnd ||
      rows.has(key)
    )
      throw new Error(
        "Nano requires unique, scoped USD cost rows within the snapshot period.",
      );
    rows.set(key, row.amountUsd);
    posted += row.amountUsd;
    if (row.bucketEnd <= lastKnownPopulatedBucketEnd)
      retainedPosted += row.amountUsd;
    lastBucketEnd = Math.max(lastBucketEnd ?? row.bucketEnd, row.bucketEnd);
  }
  if (
    retainedPosted < lastKnownVisibleUsd ||
    lastBucketEnd !== evidence.lastPopulatedBucketEnd
  )
    throw new Error(
      "Nano requires exact posted expenditure and coverage of the retained Handovr ledger.",
    );

  for (const [key, amount] of previous?.rows ?? []) {
    const current = rows.get(key);
    if (current === undefined || current < amount)
      throw new Error(
        "Nano requires reconciliation of changed or missing cost rows before submission.",
      );
  }

  const initialPosted = previous?.initialPosted ?? posted;
  const newlyVisible = posted - initialPosted;
  if (
    newlyVisible + evidence.knownAdditionalUnpostedUsd > exposureReserve ||
    posted + evidence.heldReservesUsd + exposureReserve + approval.maximumUsd >
      acceptanceCeiling
  )
    throw new Error(
      "Nano requires newly visible and unresolved charges to fit the delayed-posting contingency.",
    );

  return {
    evidence,
    observedAt,
    rows,
    posted,
    initialPosted,
    exposureWindowStartedAt:
      previous?.exposureWindowStartedAt ?? evidence.reconciledAt,
  };
}

export async function verifySnapshotHistory(approval, readReconciliation) {
  const bindings = approval.snapshotBindings;
  if (
    bindings[0].reconciliationRef !== approval.initialReconciliationRef ||
    bindings.at(-1).reconciliationRef !== approval.reconciliationRef ||
    new Set(bindings.map(({ reconciliationRef }) => reconciliationRef)).size !==
      bindings.length
  )
    throw new Error(
      "Nano requires distinct reconciliation records from the fixed initial snapshot.",
    );

  let current;
  for (const binding of bindings) {
    const raw = await readReconciliation(binding.reconciliationRef);
    current = analyzeSnapshot(raw, binding, approval, current);
  }
  if (
    current.posted !== approval.postedUsd ||
    current.evidence.heldReservesUsd !== approval.heldReservesUsd ||
    current.evidence.reconciledAt !== approval.reconciledAt
  )
    throw new Error(
      "Nano requires exact posted expenditure and held reserves from the current snapshot.",
    );

  return {
    observedAt: current.observedAt,
    exposureWindowStartedAt: current.exposureWindowStartedAt,
  };
}

export function verifySnapshotWindow(history, now) {
  if (
    now < history.exposureWindowStartedAt ||
    now >= history.exposureWindowStartedAt + windowDays * dayMs ||
    now < history.observedAt ||
    now - history.observedAt > snapshotFreshnessMs
  )
    throw new Error(
      "Nano snapshot freshness or the delayed-posting exposure window has expired.",
    );
}
