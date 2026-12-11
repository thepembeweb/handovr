import { z } from "zod";
import { parseUsdNano, usdNano } from "./financial-decimal.mjs";

export const acceptanceCeiling = parseUsdNano("0.250000000");
export const minimumHeldReserves = parseUsdNano("0.057000000");
export const sourceCommitSha = z.string().regex(/^[a-f0-9]{40}$/u);
export const sha256Digest = z.string().regex(/^[a-f0-9]{64}$/u);

export const financialEvidenceRef = z.string().uuid();
export const evidenceRef = z.string().trim().min(1).max(256);
export const evidenceDate = z.string().datetime().transform(Date.parse);
export const sourceProjectScope = z
  .object({
    organizationId: z.string().regex(/^org-[A-Za-z0-9]+$/u),
    projectId: z.string().regex(/^proj_[A-Za-z0-9]+$/u),
  })
  .strict();

export const reconciliationEvidenceFields = {
  runId: financialEvidenceRef,
  assignment: z.literal("M6-G-LA01"),
  sourceExportSha256: sha256Digest,
  sourceProjectScope,
  reportingPeriodStart: evidenceDate,
  reportingPeriodEnd: evidenceDate,
  lastPopulatedBucketEnd: evidenceDate.nullable(),
  exportGeneratedAt: evidenceDate.nullable(),
  downloadedAt: evidenceDate,
  costRows: z.array(
    z
      .object({
        projectId: sourceProjectScope.shape.projectId,
        organizationId: sourceProjectScope.shape.organizationId,
        lineItem: evidenceRef,
        bucketEnd: evidenceDate,
        currency: z.literal("USD"),
        amountUsd: usdNano,
      })
      .strict(),
  ),
  heldReservesUsd: usdNano,
  delayedPostingStatus: z.enum(["resolved", "unresolved"]),
};

const reconciliationEvidence = z.discriminatedUnion("cutoffStatus", [
  z
    .object({
      ...reconciliationEvidenceFields,
      cutoffStatus: z.literal("unavailable"),
      providerPostingCutoff: z.null(),
      postingCutoffEvidence: z.null(),
    })
    .strict(),
  z
    .object({
      ...reconciliationEvidenceFields,
      cutoffStatus: z.literal("verified"),
      providerPostingCutoff: evidenceDate,
      postingCutoffEvidence: z
        .object({
          kind: z.literal("provider-confirmed-completeness"),
          reference: evidenceRef,
          confirmedThrough: evidenceDate,
        })
        .strict(),
    })
    .strict(),
]);

// The restricted record transcribes provider evidence reviewed by the operator and observer.
export function verifyReconciliation(raw, approval) {
  const checked = reconciliationEvidence.safeParse(raw);
  if (!checked.success)
    throw new Error(
      "Nano requires a complete restricted reconciliation record.",
    );
  const evidence = checked.data;
  const { organizationId, projectId } = approval.sourceProjectScope;
  const cutoff = evidence.providerPostingCutoff;
  if (
    evidence.runId !== approval.reconciliationRef ||
    evidence.sourceProjectScope.organizationId !== organizationId ||
    evidence.sourceProjectScope.projectId !== projectId ||
    evidence.cutoffStatus !== "verified" ||
    evidence.postingCutoffEvidence.confirmedThrough !== cutoff ||
    cutoff !== approval.postedDataCutoff ||
    evidence.delayedPostingStatus !== "resolved" ||
    evidence.reportingPeriodStart >= cutoff ||
    cutoff > evidence.reportingPeriodEnd ||
    cutoff > evidence.downloadedAt ||
    evidence.downloadedAt > approval.reconciledAt ||
    (evidence.exportGeneratedAt !== null &&
      (evidence.exportGeneratedAt < cutoff ||
        evidence.exportGeneratedAt > evidence.downloadedAt)) ||
    evidence.heldReservesUsd !== approval.heldReservesUsd
  )
    throw new Error(
      "Nano requires matching Handovr reconciliation evidence and a provider-confirmed posting cutoff.",
    );

  let posted = 0n;
  let lastBucketEnd = null;
  for (const row of evidence.costRows) {
    if (
      row.projectId !== projectId ||
      row.organizationId !== organizationId ||
      row.bucketEnd <= evidence.reportingPeriodStart ||
      row.bucketEnd > cutoff
    )
      throw new Error(
        "Nano requires scoped USD cost rows within the confirmed period.",
      );
    posted += row.amountUsd;
    if (lastBucketEnd === null || row.bucketEnd > lastBucketEnd)
      lastBucketEnd = row.bucketEnd;
  }
  if (
    posted !== approval.postedUsd ||
    lastBucketEnd !== evidence.lastPopulatedBucketEnd
  )
    throw new Error(
      "Nano requires exact posted expenditure from the restricted cost evidence.",
    );
}
