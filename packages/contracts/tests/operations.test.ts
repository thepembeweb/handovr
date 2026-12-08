import { describe, expect, it } from "vitest";
import {
  artifactProposalSchema,
  persistFinalTurnInputSchema,
  claimReviewInputSchema,
  applyTurnChangesInputSchema,
  eligibleSmeTurnSchema,
  invitationAdmissionInputSchema,
  jobClaimInputSchema,
  operationFailureSchema,
} from "../src/index.js";

describe("operation boundary DTOs", () => {
  it("validates turn and review scope before persistence", () => {
    const time = "2026-12-08T09:00:00Z";
    const turn = {
      id: "turn:one",
      projectId: "project:one",
      interviewId: "interview:one",
      sequence: 1,
      role: "user",
      text: "A statement",
      timestamp: time,
      finalTranscript: true,
      interrupted: false,
    };
    const input = {
      projectId: "project:one",
      interviewId: "interview:one",
      turn,
      idempotencyKey: "persist:one",
      expectedInterviewRevision: 0,
    };
    expect(persistFinalTurnInputSchema.safeParse(input).success).toBe(true);
    expect(eligibleSmeTurnSchema.safeParse(turn).success).toBe(true);
    expect(
      eligibleSmeTurnSchema.safeParse({ ...turn, role: "assistant" }).success,
    ).toBe(false);
    expect(
      eligibleSmeTurnSchema.safeParse({ ...turn, finalTranscript: false })
        .success,
    ).toBe(false);
    expect(
      persistFinalTurnInputSchema.safeParse({
        ...input,
        turn: { ...turn, role: "assistant" },
      }).success,
    ).toBe(false);
    expect(
      persistFinalTurnInputSchema.safeParse({
        ...input,
        turn: { ...turn, projectId: "project:other" },
      }).success,
    ).toBe(false);
    const review = {
      projectId: "project:one",
      interviewId: "interview:one",
      claimId: "claim:one",
      expectedRevision: 0,
      reviewer: {
        userId: "user:one",
        role: "knowledge_manager",
        projectIds: ["project:one"],
      },
      action: {
        action: "approve",
        targetId: "claim:one",
        expectedRevision: 0,
        reviewerId: "user:one",
        timestamp: time,
      },
    };
    expect(claimReviewInputSchema.safeParse(review).success).toBe(true);
    expect(
      claimReviewInputSchema.safeParse({ ...review, expectedRevision: 1 })
        .success,
    ).toBe(false);
    expect(
      claimReviewInputSchema.safeParse({
        ...review,
        reviewer: { ...review.reviewer, projectIds: [] },
      }).success,
    ).toBe(false);
    expect(
      claimReviewInputSchema.safeParse({
        ...review,
        action: {
          ...review.action,
          action: "edit",
          editedValue: { reviewStatus: "approved" },
        },
      }).success,
    ).toBe(false);
    const application = {
      projectId: "project:one",
      interviewId: "interview:one",
      turnId: "turn:one",
      idempotencyKey: "apply:one",
      expectedInterviewRevision: 0,
      changes: {
        claims: [],
        gaps: [],
        contradictions: [],
        discovery: {
          projectId: "project:one",
          interviewId: "interview:one",
          profileId: "business-process-v1",
          profileVersion: "1",
          assessments: [],
          revision: 0,
          updatedAt: time,
        },
      },
    };
    expect(applyTurnChangesInputSchema.safeParse(application).success).toBe(
      true,
    );
    expect(
      applyTurnChangesInputSchema.safeParse({
        ...application,
        interviewId: "interview:other",
      }).success,
    ).toBe(false);
  });
  it("does not allow artifact proposals to assign authoritative review status", () => {
    const proposal = {
      type: "knowledge_document",
      sections: [
        {
          content: "Proposed content",
          support: "direct",
          sourceClaimIds: ["claim:one"],
        },
      ],
    };
    expect(artifactProposalSchema.safeParse(proposal).success).toBe(true);
    expect(
      artifactProposalSchema.safeParse({
        ...proposal,
        reviewStatus: "reviewed",
      }).success,
    ).toBe(false);
  });
  it("validates admission scope and bounds", () => {
    const input = {
      projectId: "project:one",
      interviewId: "interview:one",
      invitationId: "invitation:one",
      participantId: "participant:one",
      providerCallId: "provider-call",
      candidateCode: "synthetic",
      at: "2026-12-08T09:00:00Z",
      maxAttempts: 5,
    };
    expect(invitationAdmissionInputSchema.safeParse(input).success).toBe(true);
    expect(
      invitationAdmissionInputSchema.safeParse({ ...input, maxAttempts: 0 })
        .success,
    ).toBe(false);
    expect(
      invitationAdmissionInputSchema.safeParse({ ...input, projectId: "bad" })
        .success,
    ).toBe(false);
  });
  it("validates future job leases", () => {
    const lease = {
      jobId: "job:one",
      type: "generate_artifacts",
      leaseOwner: "worker",
      leaseToken: "token-123",
      now: "2026-12-08T09:00:00Z",
      leaseExpiresAt: "2026-12-08T09:01:00Z",
    };
    expect(jobClaimInputSchema.safeParse(lease).success).toBe(true);
    expect(
      jobClaimInputSchema.safeParse({ ...lease, leaseExpiresAt: lease.now })
        .success,
    ).toBe(false);
  });
  it.each([
    "revision_conflict",
    "duplicate",
    "invitation_expired",
    "invitation_locked",
    "invitation_consumed",
    "lease_lost",
  ])("exposes %s as a business outcome", (code) => {
    expect(operationFailureSchema.parse(code)).toBe(code);
  });
});
