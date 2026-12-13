import { z } from "zod";
import { parseUsdNano, usdNano } from "./financial-decimal.mjs";
import {
  pilotRulesetUpdatedAt,
  qualificationRefs,
} from "./release-model-pilot-authority.mjs";
import {
  pilotSha256,
  prepareReleaseModelPilot,
} from "./release-model-pilot-fixtures.mjs";

export const qualificationWorkload = z.enum(["m1", "m2"]);
const sha = z.string().regex(/^[a-f0-9]{64}$/u);
const commit = z.string().regex(/^[a-f0-9]{40}$/u);
const uuid = z.string().uuid();
const label = z.string().trim().min(1).max(200);
const instant = z.string().datetime().transform(Date.parse);
const scope = z
  .object({
    organization: z.string().regex(/^org[-_][A-Za-z0-9_-]+$/u),
    project: z.string().regex(/^proj_[A-Za-z0-9_-]+$/u),
  })
  .strict();

export const qualificationSlots = {
  m1: {
    fixtureWorkload: "discovery",
    approvalId: "c4f46991-503d-45d7-a266-76c24ff42699",
    reportId: "0f00d66a-21cb-4814-a8c5-08cc7ac04597",
    ref: qualificationRefs.m1,
    requestSha256:
      "75dd3b64addeb506ce17c174cf24472b974c96babd90b6d01f2d4dc1b683941a",
    exactInputTokens: 1218,
    inputTokenLimit: 4250,
    outputTokenLimit: 2200,
    maximumUsd: "0.016000000",
    deadlineMs: 6500,
  },
  m2: {
    fixtureWorkload: "artifact",
    approvalId: "50625a88-2fef-48e5-a45c-650242fb9e97",
    reportId: "1375a85e-7663-456d-b26c-2671b552a869",
    ref: qualificationRefs.m2,
    requestSha256:
      "e67a7befa8f035a0fa0bfe0183e0bbdeb6fa5e97694bf186e838f0449f490cde",
    exactInputTokens: 1988,
    inputTokenLimit: 110000,
    outputTokenLimit: 8000,
    maximumUsd: "0.035000000",
    deadlineMs: 120000,
  },
};

const approvalSchema = z
  .object({
    assignment: z.literal("m6-j-001-la02-qualification"),
    status: z.literal("execution_confirmed"),
    runId: uuid,
    workload: qualificationWorkload,
    exactSource: commit,
    requestSha256: sha,
    ownerConfirmationRef: label,
    independentReviewRef: label,
    operator: label,
    reviewer: label,
    host: label,
    scope,
    exactInputTokens: z.number().int().positive(),
    maximumUsd: usdNano,
    maximumAttempts: z.literal(1),
    retries: z.literal(0),
    evidenceId: uuid,
    evidenceSha256: sha,
    ruleset: z
      .object({
        rulesetId: z.number().int().positive().safe(),
        rulesetUpdatedAtUtc: pilotRulesetUpdatedAt,
        reviewedAtUtc: instant,
        reviewRef: label,
        noBypassReviewed: z.literal(true),
      })
      .strict(),
    localDatabase: z
      .string()
      .regex(/^handovr_la02_[a-z0-9_]+$/u)
      .optional(),
    confirmedAtUtc: instant,
    startsAtUtc: instant,
    endsAtUtc: instant,
  })
  .strict();

const evidenceSchema = z
  .object({
    runId: uuid,
    workload: qualificationWorkload,
    scope,
    requestSha256: sha,
    exactInputTokens: z.number().int().positive(),
    accountReviewRef: label,
    countReceiptRef: label,
    fundingReviewRef: label,
    reviewer: label,
    billingBasis: z.literal("global-standard"),
    generationPermissionsVerified: z.literal(true),
    requestsPerMinute: z.number().int().positive(),
    tokensPerMinute: z.number().int().positive(),
    inputUsdPerMillion: z.number().finite().nonnegative(),
    cachedInputUsdPerMillion: z.number().finite().nonnegative(),
    outputUsdPerMillion: z.number().finite().nonnegative(),
    existingOpenAiHoldUsd: usdNano,
    availableAfterHoldsAndCommitmentsUsd: usdNano,
    allocatedForThisWorkloadUsd: usdNano,
    reviewedAtUtc: instant,
    validUntilUtc: instant,
  })
  .strict();

export async function prepareQualification(workload) {
  const selected = qualificationWorkload.parse(workload);
  const slot = qualificationSlots[selected];
  const fixture = (await prepareReleaseModelPilot())[slot.fixtureWorkload];
  if (fixture.requestSha256 !== slot.requestSha256)
    throw new Error("Qualification request differs from the verified fixture.");
  return { ...fixture, ...slot };
}

export function verifyQualificationRecords(raw, proof, slot, identity, now) {
  const a = approvalSchema.parse(raw);
  const e = evidenceSchema.parse(proof);
  const price = slot.profile.model.pricing;
  const ceiling = parseUsdNano(slot.maximumUsd);
  if (
    a.workload !== identity.workload ||
    a.runId !== slot.approvalId ||
    a.exactSource !== identity.sourceSha ||
    a.operator !== identity.operator ||
    a.host !== identity.host ||
    a.reviewer.toLowerCase() === a.operator.toLowerCase() ||
    a.requestSha256 !== slot.requestSha256 ||
    a.exactInputTokens !== slot.exactInputTokens ||
    a.maximumUsd !== ceiling ||
    Boolean(a.localDatabase) !== (a.workload === "m2") ||
    e.runId !== a.evidenceId ||
    pilotSha256(JSON.stringify(proof)) !== a.evidenceSha256 ||
    e.workload !== a.workload ||
    e.scope.organization !== a.scope.organization ||
    e.scope.project !== a.scope.project ||
    e.requestSha256 !== slot.requestSha256 ||
    e.exactInputTokens !== slot.exactInputTokens ||
    e.reviewer !== a.reviewer ||
    e.tokensPerMinute < slot.inputTokenLimit + slot.outputTokenLimit ||
    e.inputUsdPerMillion !== price.uncachedInputPerMillion ||
    e.cachedInputUsdPerMillion !== price.cachedInputPerMillion ||
    e.outputUsdPerMillion !== price.outputPerMillion ||
    e.existingOpenAiHoldUsd < parseUsdNano("0.057000000") ||
    e.availableAfterHoldsAndCommitmentsUsd < ceiling ||
    e.allocatedForThisWorkloadUsd !== ceiling ||
    e.reviewedAtUtc > a.confirmedAtUtc ||
    a.ruleset.reviewedAtUtc > a.confirmedAtUtc ||
    a.ruleset.reviewedAtUtc <
      (Math.floor(Date.parse(a.ruleset.rulesetUpdatedAtUtc) / 1000) + 1) *
        1000 ||
    a.confirmedAtUtc > a.startsAtUtc ||
    now < a.startsAtUtc ||
    now + slot.deadlineMs > a.endsAtUtc ||
    a.endsAtUtc > e.validUntilUtc
  )
    throw new Error(
      "Qualification authority, scope, funding or window does not match.",
    );
  return a;
}
