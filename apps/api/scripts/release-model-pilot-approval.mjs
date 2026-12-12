import { z } from "zod";
import { usdNano } from "./financial-decimal.mjs";
import { pilotRulesetUpdatedAt } from "./release-model-pilot-authority.mjs";
import {
  pilotSha256,
  pilotWorkloads,
} from "./release-model-pilot-fixtures.mjs";

export const pilotApprovalId = "c9e2d561-e78a-4039-a34e-e4d0fa844d04";
export const pilotAssignment = "handovr-release-model-pilot-v1";
export const pilotRecords = {
  discovery: {
    marker: "353143bf-d888-4bac-afe6-5f15bddc8401",
    evidence: "496b1334-5a9f-44cb-b4dc-a2a5e4673da7",
    report: "6b4e2269-d53a-4826-b652-57cdedc57d9e",
  },
  artifact: {
    marker: "28071799-182a-4c9c-a07e-456ba204a0a1",
    evidence: "a5debb6b-820f-4ab0-8392-14997f901863",
    report: "dd34b51b-d421-4655-a52e-5fc02820cdd5",
  },
};

const ceiling = 250_000_000n;
const minimumExistingHolds = 57_000_000n;
const pilotReserve = 51_000_000n;
const ledgerStart = Date.parse("2026-12-01T00:00:00Z");
const dayMs = 86_400_000;
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const commitSha = z.string().regex(/^[a-f0-9]{40}$/u);
const reference = z.string().trim().min(1).max(200);
const instant = z.string().datetime().transform(Date.parse);
const money = z.literal("0.051000000");
const scope = z
  .object({
    organization: z.string().regex(/^org[-_][a-zA-Z0-9]+$/u),
    project: z.string().regex(/^proj_[a-zA-Z0-9]+$/u),
  })
  .strict();
const reviewedSlot = z
  .object({
    model: reference,
    requestSha256: sha256,
    exactInputTokens: z.number().int().positive().safe(),
    tokenCountEvidenceRef: reference,
    inputTokenLimit: z.number().int().positive().safe(),
    outputTokenLimit: z.number().int().positive().safe(),
    deadlineMs: z.number().int().positive().safe(),
    maximumAttempts: z.literal(1),
    retries: z.literal(0),
    inputUsdPerMillion: z.number().finite().nonnegative(),
    cachedInputUsdPerMillion: z.number().finite().nonnegative(),
    outputUsdPerMillion: z.number().finite().nonnegative(),
  })
  .strict();

const approvalSchema = z
  .object({
    runId: z.literal(pilotApprovalId),
    assignment: z.literal(pilotAssignment),
    status: z.literal("approved"),
    ownerApprovalRef: reference,
    executionReviewRef: reference,
    sharedAuthority: z
      .object({
        rulesetId: z.number().int().positive().safe(),
        rulesetUpdatedAtUtc: pilotRulesetUpdatedAt,
        protectionReviewedAtUtc: instant,
        protectionReviewRef: reference,
        noBypassReviewed: z.literal(true),
      })
      .strict(),
    exactSource: commitSha,
    operator: reference,
    host: reference,
    reviewer: reference,
    scope,
    evidenceRetentionApproved: z.literal(true),
    billingBasis: z.literal("global-standard"),
    pricingEvidenceRef: reference,
    pricingVerifiedAtUtc: instant,
    pricingValidUntilUtc: instant,
    reconciliationRef: z.string().uuid(),
    reconciliationSha256: sha256,
    postingRiskApprovalRef: reference.optional(),
    maximumUsd: money,
    approvedAtUtc: instant,
    startsAtUtc: instant,
    expiresAtUtc: instant,
    slots: z
      .object({
        discovery: reviewedSlot.extend({
          reserveUsd: z.literal("0.016000000").pipe(usdNano),
        }),
        artifact: reviewedSlot.extend({
          reserveUsd: z.literal("0.035000000").pipe(usdNano),
        }),
      })
      .strict(),
  })
  .strict();

const reconcileSchema = z
  .object({
    runId: z.string().uuid(),
    assignment: z.literal(pilotAssignment),
    status: z.literal("independently_reviewed"),
    reviewer: reference,
    reviewRef: reference,
    scope,
    archiveRef: z.string().uuid(),
    archiveSha256: sha256,
    reportingStartUtc: instant,
    reportingEndExclusiveUtc: instant,
    observedAtUtc: instant,
    reviewedAtUtc: instant,
    validUntilUtc: instant,
    visiblePostedUsd: usdNano,
    existingHoldsUsd: usdNano,
    otherCommitmentsUsd: usdNano,
    posting: z.discriminatedUnion("mode", [
      z
        .object({
          mode: z.literal("reconciled"),
          evidenceRef: reference,
          cutoffUtc: instant,
        })
        .strict(),
      z
        .object({
          mode: z.literal("pilot_risk_approved"),
          evidenceRef: reference,
          ownerApprovalRef: reference,
          exposureReserveUsd: usdNano,
          confirmedThroughUtc: instant.nullable(),
          riskCoveredFromUtc: instant,
          riskCoveredThroughUtc: instant,
        })
        .strict(),
    ]),
    remainingBeforePilotUsd: usdNano,
  })
  .strict();

export function pilotRecordDigest(raw) {
  return pilotSha256(JSON.stringify(raw));
}

export function verifyPilotApproval(raw, { sourceSha, operator, host, slots }) {
  const checked = approvalSchema.safeParse(raw);
  if (!checked.success)
    throw new Error("Pilot requires a complete restricted owner approval.");
  const a = checked.data;
  if (
    a.exactSource !== sourceSha ||
    a.operator !== operator ||
    a.host !== host ||
    a.reviewer.toLowerCase() === operator.toLowerCase()
  )
    throw new Error(
      "Pilot approval must match the clean source, operator host, and independent reviewer.",
    );
  const protection = a.sharedAuthority;
  // Keep the independent observation after the revision's UTC second,
  // including when GitHub supplies only whole-second precision.
  const revisionSecond = Math.floor(
    Date.parse(protection.rulesetUpdatedAtUtc) / 1000,
  );
  if (
    protection.protectionReviewedAtUtc < (revisionSecond + 1) * 1000 ||
    protection.protectionReviewedAtUtc > a.approvedAtUtc
  )
    throw new Error(
      "Pilot requires a completed independent review of the ruleset revision before approval.",
    );
  for (const workload of pilotWorkloads) {
    const approved = a.slots[workload];
    const slot = slots[workload];
    const { modelId, model, acceptance } = slot.profile;
    if (
      acceptance !== "evaluation_only" ||
      approved.model !== modelId ||
      approved.requestSha256 !== slot.requestSha256 ||
      approved.exactInputTokens > slot.inputTokenLimit ||
      approved.inputTokenLimit !== slot.inputTokenLimit ||
      approved.outputTokenLimit !== slot.outputTokenLimit ||
      approved.deadlineMs !== slot.deadlineMs ||
      approved.reserveUsd !== BigInt(slot.reserveMicroUsd) * 1000n ||
      approved.inputUsdPerMillion !== model.pricing.uncachedInputPerMillion ||
      approved.cachedInputUsdPerMillion !==
        model.pricing.cachedInputPerMillion ||
      approved.outputUsdPerMillion !== model.pricing.outputPerMillion
    )
      throw new Error(
        "Pilot request, token count, deadline, or verified rate differs from the reviewed plan.",
      );
  }
  return a;
}

export function verifyPilotReconciliation(raw, a) {
  const checked = reconcileSchema.safeParse(raw);
  if (!checked.success || pilotRecordDigest(raw) !== a.reconciliationSha256)
    throw new Error(
      "Pilot requires the exact independently reviewed reconciliation.",
    );
  const r = checked.data;
  const reserve =
    r.posting.mode === "pilot_risk_approved"
      ? r.posting.exposureReserveUsd
      : 0n;
  if (
    r.runId !== a.reconciliationRef ||
    r.scope.project !== a.scope.project ||
    r.scope.organization !== a.scope.organization ||
    r.reviewer !== a.reviewer ||
    r.reportingStartUtc !== ledgerStart ||
    r.reportingEndExclusiveUtc < r.observedAtUtc ||
    r.observedAtUtc <= r.reportingStartUtc ||
    r.observedAtUtc < r.reportingEndExclusiveUtc - dayMs ||
    r.reviewedAtUtc < r.observedAtUtc ||
    a.approvedAtUtc < r.reviewedAtUtc ||
    r.existingHoldsUsd < minimumExistingHolds ||
    r.remainingBeforePilotUsd !==
      ceiling -
        r.visiblePostedUsd -
        r.existingHoldsUsd -
        r.otherCommitmentsUsd -
        reserve ||
    r.remainingBeforePilotUsd < pilotReserve
  )
    throw new Error(
      "Pilot reconciliation scope, chronology, holds, or available reserve is invalid.",
    );
  if (r.posting.mode === "reconciled") {
    if (
      r.posting.cutoffUtc !== r.observedAtUtc ||
      a.postingRiskApprovalRef !== undefined
    )
      throw new Error("Pilot posting reconciliation is inconsistent.");
  } else {
    const coveredThrough = r.posting.confirmedThroughUtc ?? r.reportingStartUtc;
    if (
      reserve <= 0n ||
      r.posting.ownerApprovalRef !== a.postingRiskApprovalRef ||
      coveredThrough < r.reportingStartUtc ||
      coveredThrough > r.observedAtUtc ||
      r.posting.riskCoveredFromUtc < r.reportingStartUtc ||
      r.posting.riskCoveredFromUtc > coveredThrough ||
      r.posting.riskCoveredThroughUtc < r.observedAtUtc
    )
      throw new Error(
        "Pilot owner risk approval must reserve coverage for the entire unresolved posting interval.",
      );
  }
  return r;
}

export function verifyPilotWindow(a, reconciliation, slot, now) {
  if (
    a.pricingVerifiedAtUtc > a.approvedAtUtc ||
    a.approvedAtUtc > a.startsAtUtc ||
    a.startsAtUtc > now ||
    a.expiresAtUtc > a.pricingValidUntilUtc ||
    a.expiresAtUtc > reconciliation.validUntilUtc ||
    now + slot.deadlineMs > a.expiresAtUtc ||
    now >= a.expiresAtUtc ||
    (slot.profile.model.lifecycle.shutdownDate &&
      Date.parse(slot.profile.model.lifecycle.shutdownDate) <=
        now + slot.deadlineMs)
  )
    throw new Error(
      "Pilot execution window, rate evidence, or reconciliation is unavailable or expired.",
    );
}
