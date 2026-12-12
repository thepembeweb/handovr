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
  sourceProjectScope,
} from "./discovery-nano-reconciliation.mjs";
import { parseUsdNano, usdNano } from "./financial-decimal.mjs";

const dayMs = 24 * 60 * 60 * 1000;
const snapshotFreshnessHours = 24;
const snapshotFreshnessMs = snapshotFreshnessHours * 60 * 60 * 1000;
const exposureWindowDays = 3;
const exposureWindowMs = exposureWindowDays * dayMs;
const overallPolicyValidityDays = 7;
const policyDurationMs = overallPolicyValidityDays * dayMs;
const dailyExposureLimitUsd = "0.010000000";
const exposureReserve =
  parseUsdNano(dailyExposureLimitUsd) * BigInt(exposureWindowDays);
const policyVersion = "M6-G-LA01-OWNER-R02-3D";
const policyApprovalRef = "https://github.com/thepembeweb/handovr/pull/33";
const amendmentApprovalRef = "https://github.com/thepembeweb/handovr/pull/38";
const lastKnownVisibleUsd = parseUsdNano("0.004476235");
const lastKnownReportingStart = Date.parse("2026-12-01T00:00:00Z");
const lastKnownPopulatedBucketEnd = Date.parse("2026-12-11T00:00:00Z");

export const snapshotReconciliationMode =
  "owner_approved_snapshot_with_exposure_reserve";
// Keep the superseded baseline and status in their original slots.
export const snapshotBaselineRecordId = "fd562200-ffca-4b72-a19b-9cbe22a292e5";
export const snapshotPolicyStatusRecordId =
  "f9146c18-733b-4f6c-ab2d-e11bfd00d6db";

// GitHub PR #33 merge into main. The 168-hour validity is measured from mergedAt.
export const approvedSnapshotPolicyMerge = Object.freeze({
  sha: "d7dd31b16d343095f76287e2e4e2d839d9240249",
  mergedAt: "2026-12-11T15:20:24Z",
});

// GitHub PR #38 supersedes the exposure term without renewing PR #33.
export const approvedSnapshotPolicyAmendment = Object.freeze({
  reviewedHead: "157e8b8e1999f7fdafd177eb9b2d951d3c082ec1",
  sha: "1963ea9317f6034afdad34dc9aa1455386650d77",
  mergedAt: "2026-12-12T15:41:02Z",
});

const originalEffectiveAt = Date.parse(approvedSnapshotPolicyMerge.mergedAt);
const originalExpiry = originalEffectiveAt + policyDurationMs;
const amendmentEffectiveAt = Date.parse(
  approvedSnapshotPolicyAmendment.mergedAt,
);

// The approved GitHub merge times are pinned to their published UTC seconds.
const policyDate = z.string().datetime({ precision: 0 }).transform(Date.parse);

const policyIdentity = {
  reconciliationMode: z.literal(snapshotReconciliationMode),
  policyVersion: z.literal(policyVersion),
  ownerPolicyApprovalRef: z.literal(policyApprovalRef),
  policyMergeSha: sourceCommitSha,
  policyEffectiveAt: policyDate,
  ownerPolicyAmendmentRef: z.literal(amendmentApprovalRef),
  policyAmendmentReviewedHead: sourceCommitSha,
  policyAmendmentMergeSha: sourceCommitSha,
  policyAmendmentEffectiveAt: policyDate,
  residualReportingRiskAcknowledged: z.literal(true),
};

const mergeEvidence = z
  .object({
    sha: sourceCommitSha,
    mergedAt: policyDate,
  })
  .strict();

const authorityEvidence = z
  .object({
    original: mergeEvidence,
    amendment: mergeEvidence.extend({ reviewedHead: sourceCommitSha }),
  })
  .strict();

const snapshotBinding = z
  .object({
    reconciliationRef: financialEvidenceRef,
    sourceExportSha256: sha256Digest,
    reconciliationSha256: sha256Digest,
    provenanceRef: financialEvidenceRef,
    provenanceSha256: sha256Digest,
  })
  .strict();

const snapshotBaseline = z
  .object({
    ...policyIdentity,
    runId: z.literal(snapshotBaselineRecordId),
    sourceProjectScope,
    ownerBaselineApprovalRef: evidenceRef,
    sealedAt: evidenceDate,
    initialSnapshot: snapshotBinding,
  })
  .strict();

const snapshotPolicyStatus = z
  .object({
    ...policyIdentity,
    runId: z.literal(snapshotPolicyStatusRecordId),
    sourceProjectScope,
    ownerStatusRef: evidenceRef,
    statusAt: evidenceDate,
    state: z.enum(["active", "revoked"]),
    baselineSha256: sha256Digest,
  })
  .strict();

const exportEvent = z
  .object({
    exportRef: evidenceRef,
    observedAt: evidenceDate,
  })
  .strict();

const exportProvenance = z
  .object({
    ...policyIdentity,
    runId: financialEvidenceRef,
    sourceProjectScope,
    reconciliationRef: financialEvidenceRef,
    reconciliationSha256: sha256Digest,
    sourceExportSha256: sha256Digest,
    captureEvidenceRef: evidenceRef,
    observer: evidenceRef,
    verifiedAt: evidenceDate,
    generatedAt: evidenceDate.nullable(),
    request: exportEvent.nullable(),
    download: exportEvent.extend({ archiveRef: financialEvidenceRef }),
  })
  .strict();

export const snapshotApprovalFields = {
  ...policyIdentity,
  dailyUnpostedExposureLimitUsd: z.literal(dailyExposureLimitUsd).pipe(usdNano),
  postingExposureWindowDays: z.literal(exposureWindowDays),
  snapshotFreshnessHours: z.literal(snapshotFreshnessHours),
  delayedPostingExposureReserveUsd: usdNano,
  remainingAfterReservationsUsd: usdNano,
  reportingPeriodStart: evidenceDate,
  initialReconciliationRef: financialEvidenceRef,
  snapshotBindings: z.array(snapshotBinding).nonempty(),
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

// Hash the parsed restricted record separately from the original Cost export bytes.
export function snapshotRecordSha256(record) {
  return createHash("sha256").update(JSON.stringify(record)).digest("hex");
}

export function verifySnapshotApproval(approval, verifiedAuthority, now) {
  const authority = authorityEvidence.safeParse(verifiedAuthority);
  if (
    !authority.success ||
    authority.data.original.sha !== approvedSnapshotPolicyMerge.sha ||
    authority.data.original.mergedAt !== originalEffectiveAt ||
    authority.data.amendment.sha !== approvedSnapshotPolicyAmendment.sha ||
    authority.data.amendment.reviewedHead !==
      approvedSnapshotPolicyAmendment.reviewedHead ||
    authority.data.amendment.mergedAt !== amendmentEffectiveAt ||
    amendmentEffectiveAt < originalEffectiveAt ||
    amendmentEffectiveAt >= originalExpiry ||
    approval.policyMergeSha !== approvedSnapshotPolicyMerge.sha ||
    approval.policyEffectiveAt !== originalEffectiveAt ||
    approval.policyAmendmentReviewedHead !==
      approvedSnapshotPolicyAmendment.reviewedHead ||
    approval.policyAmendmentMergeSha !== approvedSnapshotPolicyAmendment.sha ||
    approval.policyAmendmentEffectiveAt !== amendmentEffectiveAt ||
    approval.reconciledAt < amendmentEffectiveAt ||
    approval.approvedAt < amendmentEffectiveAt ||
    now < amendmentEffectiveAt ||
    now >= originalExpiry ||
    approval.ownerApprovalRef === policyApprovalRef ||
    approval.ownerApprovalRef === amendmentApprovalRef
  )
    throw new Error(
      "Nano requires the active, verified PR #33 and PR #38 authorities and a separate screening approval.",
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

function matchesPolicyScope(record, approval) {
  return (
    record.policyMergeSha === approval.policyMergeSha &&
    record.policyEffectiveAt === approval.policyEffectiveAt &&
    record.policyAmendmentReviewedHead ===
      approval.policyAmendmentReviewedHead &&
    record.policyAmendmentMergeSha === approval.policyAmendmentMergeSha &&
    record.policyAmendmentEffectiveAt === approval.policyAmendmentEffectiveAt &&
    record.sourceProjectScope.organizationId ===
      approval.sourceProjectScope.organizationId &&
    record.sourceProjectScope.projectId ===
      approval.sourceProjectScope.projectId
  );
}

export function verifySnapshotBaseline(raw, approval) {
  const result = snapshotBaseline.safeParse(raw);
  if (!result.success)
    throw new Error(
      "Nano requires an independently sealed reconciliation baseline.",
    );
  const baseline = result.data;
  if (
    !matchesPolicyScope(baseline, approval) ||
    baseline.ownerBaselineApprovalRef === approval.ownerApprovalRef ||
    baseline.ownerBaselineApprovalRef === policyApprovalRef ||
    baseline.ownerBaselineApprovalRef === amendmentApprovalRef ||
    baseline.sealedAt < approval.policyAmendmentEffectiveAt ||
    baseline.sealedAt > approval.reconciledAt ||
    baseline.initialSnapshot.reconciliationRef !==
      approval.initialReconciliationRef ||
    snapshotRecordSha256(baseline.initialSnapshot) !==
      snapshotRecordSha256(approval.snapshotBindings[0])
  )
    throw new Error(
      "Nano requires the original, independently sealed reconciliation baseline.",
    );
  return { sealedAt: baseline.sealedAt, digest: snapshotRecordSha256(raw) };
}

export function verifySnapshotPolicyStatus(raw, approval, baseline, now) {
  const result = snapshotPolicyStatus.safeParse(raw);
  if (
    !result.success ||
    result.data.state !== "active" ||
    !matchesPolicyScope(result.data, approval) ||
    result.data.baselineSha256 !== baseline.digest ||
    result.data.statusAt < baseline.sealedAt ||
    result.data.statusAt > now
  )
    throw new Error(
      "Nano requires current, active policy authorization for the sealed baseline.",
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
    !matchesPolicyScope(evidence, approval) ||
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
    evidence.reconciledAt < approval.policyAmendmentEffectiveAt ||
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
  };
}

async function verifyOriginalExport(
  raw,
  binding,
  evidence,
  approval,
  hashCostExport,
) {
  const result = exportProvenance.safeParse(raw);
  if (!result.success)
    throw new Error("Nano requires verified original Cost export provenance.");
  const provenance = result.data;
  if (
    provenance.runId !== binding.provenanceRef ||
    snapshotRecordSha256(raw) !== binding.provenanceSha256 ||
    !matchesPolicyScope(provenance, approval) ||
    provenance.observer !== approval.observer ||
    provenance.reconciliationRef !== evidence.runId ||
    provenance.reconciliationSha256 !== binding.reconciliationSha256 ||
    provenance.sourceExportSha256 !== evidence.sourceExportSha256 ||
    provenance.generatedAt !== evidence.exportGeneratedAt ||
    (provenance.request?.observedAt ?? null) !== evidence.exportRequestedAt ||
    provenance.download.observedAt !== evidence.downloadedAt ||
    provenance.verifiedAt < evidence.downloadedAt ||
    provenance.verifiedAt > evidence.reconciledAt ||
    (provenance.request &&
      provenance.request.exportRef !== provenance.download.exportRef) ||
    (!provenance.request && provenance.generatedAt === null)
  )
    throw new Error(
      "Nano requires the original Cost export provenance to match the approved snapshot.",
    );

  const digest = await hashCostExport(provenance.download.archiveRef);
  if (digest !== provenance.sourceExportSha256)
    throw new Error(
      "Nano requires the original Cost export bytes to match the verified digest.",
    );

  return provenance.download;
}

export async function verifySnapshotHistory(
  approval,
  baseline,
  { readReconciliation, hashCostExport },
) {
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

  const exportRefs = new Set();
  const archiveRefs = new Set();
  let current;
  for (const binding of bindings) {
    const raw = await readReconciliation(binding.reconciliationRef);
    const next = analyzeSnapshot(raw, binding, approval, current);
    if (!current && next.evidence.reconciledAt !== baseline.sealedAt)
      throw new Error(
        "Nano requires the original reconciliation time to match the sealed baseline.",
      );
    current = next;
    const provenance = await readReconciliation(binding.provenanceRef);
    const { exportRef, archiveRef } = await verifyOriginalExport(
      provenance,
      binding,
      current.evidence,
      approval,
      hashCostExport,
    );
    if (exportRefs.has(exportRef) || archiveRefs.has(archiveRef))
      throw new Error(
        "Nano requires a distinct original Cost export for each snapshot.",
      );
    exportRefs.add(exportRef);
    archiveRefs.add(archiveRef);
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
    exposureWindowStartedAt: baseline.sealedAt,
  };
}

export function verifySnapshotWindow(history, now) {
  if (
    now < history.exposureWindowStartedAt ||
    now >= history.exposureWindowStartedAt + exposureWindowMs ||
    now < history.observedAt ||
    now - history.observedAt > snapshotFreshnessMs
  )
    throw new Error(
      "Nano snapshot freshness or the delayed-posting exposure window has expired.",
    );
}
