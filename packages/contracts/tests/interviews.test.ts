import { describe, expect, it } from "vitest";
import { interviewSchema } from "../src/interviews.js";

const time = "2026-12-08T09:00:00Z";
const base = {
  id: "interview:one",
  projectId: "project:one",
  participantId: "participant:one",
  status: "active",
  consentStatus: "granted",
  consentDisclosureVersion: "v1",
  consentRecord: {
    interviewId: "interview:one",
    participantId: "participant:one",
    disclosureVersion: "v1",
    consentedAt: time,
    scopeAccepted: true,
    revision: 0,
  },
  invitation: {
    id: "invitation:one",
    interviewId: "interview:one",
    participantId: "participant:one",
    expiresAt: time,
    isLocked: false,
    failedAttempts: 0,
  },
  defaultDurationSeconds: 900,
  maxDurationSeconds: 1800,
  revision: 0,
  createdAt: time,
  updatedAt: time,
};
describe("interview consent and scope invariants", () => {
  it("accepts active interviews with matching granted consent", () => {
    expect(interviewSchema.safeParse(base).success).toBe(true);
  });
  it.each(["pending", "declined", "withdrawn"])(
    "rejects active %s consent",
    (consentStatus) => {
      expect(
        interviewSchema.safeParse({ ...base, consentStatus }).success,
      ).toBe(false);
    },
  );
  it("rejects missing disclosure, record or mismatched identities", () => {
    for (const change of [
      { consentDisclosureVersion: undefined },
      { consentRecord: undefined },
      {
        consentRecord: {
          ...base.consentRecord,
          participantId: "participant:other",
        },
      },
      {
        consentRecord: {
          ...base.consentRecord,
          interviewId: "interview:other",
        },
      },
      {
        invitation: { ...base.invitation, participantId: "participant:other" },
      },
      { invitation: { ...base.invitation, interviewId: "interview:other" } },
    ])
      expect(interviewSchema.safeParse({ ...base, ...change }).success).toBe(
        false,
      );
  });
  it.each(["cancelled", "failed", "interrupted"])(
    "allows %s before consent",
    (status) => {
      expect(
        interviewSchema.safeParse({
          ...base,
          status,
          consentStatus: "pending",
          consentRecord: undefined,
          consentDisclosureVersion: undefined,
        }).success,
      ).toBe(true);
    },
  );
});
