import { describe, expect, it } from "vitest";
import {
  dimensionAssessmentSchema,
  type DimensionAssessment,
} from "@handovr/contracts";
import { calculateCoverage } from "../src/coverage.js";
import {
  validateTerminalNotification,
  validateTransition,
} from "../src/lifecycle.js";
import { validateClaimEvidence, type TurnRef } from "../src/evidence.js";
import { businessProcessDiscoveryProfile } from "../src/profile.js";
import { claimStatusAfterReview } from "../src/review.js";

const scope = { projectId: "project:1", interviewId: "interview:1" };
const turn: TurnRef = {
  id: "turn:1",
  ...scope,
  role: "user",
  finalTranscript: true,
  interrupted: false,
};
const claim = {
  id: "claim:1",
  ...scope,
  sourceTurnIds: ["turn:1"],
  revision: 0,
};
const assessment = (
  dimensionId: DimensionAssessment["dimensionId"],
  state: DimensionAssessment["state"],
): DimensionAssessment => ({
  dimensionId,
  state,
  evidenceTurnIds: state === "unexplored" ? [] : ["turn:1"],
  ...(state === "not_applicable"
    ? { reason: "Not relevant to this process" }
    : {}),
});
const coverage = (
  assessments: DimensionAssessment[],
  turns: TurnRef[] = [turn],
) => calculateCoverage({ ...scope, assessments }, turns);
const all = (state: DimensionAssessment["state"]) =>
  businessProcessDiscoveryProfile.dimensions.map((item) =>
    assessment(item.id, state),
  );

describe("business process coverage", () => {
  it("uses the complete profile when assessments are missing", () => {
    expect(coverage([])).toBe(0);
    expect(coverage([assessment("purpose", "addressed")])).toBe(5);
    expect(coverage([assessment("activities", "partial")])).toBe(7.5);
    expect(
      coverage([
        assessment("purpose", "addressed"),
        assessment("rules", "addressed"),
      ]),
    ).toBe(20);
  });
  it("scores the full profile", () => {
    expect(coverage(all("unexplored"))).toBe(0);
    expect(coverage(all("addressed"))).toBe(100);
    expect(coverage(all("partial"))).toBe(50);
  });
  it("excludes only explicitly validated N/A dimensions", () => {
    expect(
      coverage([
        assessment("purpose", "addressed"),
        assessment("trigger", "not_applicable"),
      ]),
    ).toBeCloseTo(5.2631579);
    expect(coverage([assessment("trigger", "not_applicable")])).toBe(0);
    expect(coverage(all("not_applicable"))).toBeUndefined();
  });
  it("prevents profile mutation", () => {
    expect(Object.isFrozen(businessProcessDiscoveryProfile)).toBe(true);
    expect(Object.isFrozen(businessProcessDiscoveryProfile.dimensions)).toBe(
      true,
    );
    expect(
      businessProcessDiscoveryProfile.dimensions.every(Object.isFrozen),
    ).toBe(true);
    expect(
      businessProcessDiscoveryProfile.dimensions.reduce(
        (sum, item) => sum + item.weight,
        0,
      ),
    ).toBe(100);
  });
  it("rejects duplicate, unknown and invalid states", () => {
    expect(() =>
      coverage([
        assessment("purpose", "partial"),
        assessment("purpose", "addressed"),
      ]),
    ).toThrow();
    expect(
      dimensionAssessmentSchema.safeParse({
        dimensionId: "unknown",
        state: "addressed",
        evidenceTurnIds: ["turn:1"],
      }).success,
    ).toBe(false);
    expect(
      dimensionAssessmentSchema.safeParse({
        dimensionId: "purpose",
        state: "invalid",
        evidenceTurnIds: ["turn:1"],
      }).success,
    ).toBe(false);
  });
  it.each(["partial", "addressed", "not_applicable"] as const)(
    "requires eligible evidence for %s",
    (state) => {
      expect(() =>
        coverage([
          {
            dimensionId: "purpose",
            state,
            evidenceTurnIds: [],
            reason: "reason",
          },
        ]),
      ).toThrow();
      expect(() => coverage([assessment("purpose", state)], [])).toThrow();
      expect(() =>
        coverage(
          [assessment("purpose", state)],
          [{ ...turn, finalTranscript: false }],
        ),
      ).toThrow();
      expect(() =>
        coverage(
          [assessment("purpose", state)],
          [{ ...turn, role: "assistant" }],
        ),
      ).toThrow();
      expect(() =>
        coverage(
          [assessment("purpose", state)],
          [{ ...turn, projectId: "project:other" }],
        ),
      ).toThrow();
      expect(() =>
        coverage(
          [assessment("purpose", state)],
          [{ ...turn, interviewId: "interview:other" }],
        ),
      ).toThrow();
      expect(() =>
        coverage([
          {
            ...assessment("purpose", state),
            evidenceTurnIds: ["turn:1", "turn:1"],
          },
        ]),
      ).toThrow();
    },
  );
  it("rejects a blank N/A reason", () => {
    expect(() =>
      coverage([{ ...assessment("purpose", "not_applicable"), reason: " " }]),
    ).toThrow();
  });
});

describe("SME evidence", () => {
  it("accepts completed SME input even when interrupted", () => {
    expect(() =>
      validateClaimEvidence(claim, [{ ...turn, interrupted: true }], 0),
    ).not.toThrow();
  });
  it("accepts an SME confirmation without treating the assistant summary as evidence", () => {
    const summary: TurnRef = {
      ...turn,
      id: "turn:summary",
      role: "assistant",
      deliveryStatus: "confirmed_delivered",
    };
    const confirmation: TurnRef = { ...turn, id: "turn:confirmation" };
    expect(() =>
      validateClaimEvidence(
        { ...claim, sourceTurnIds: ["turn:confirmation"] },
        [summary, confirmation],
        0,
      ),
    ).not.toThrow();
    expect(() =>
      validateClaimEvidence(
        { ...claim, sourceTurnIds: ["turn:summary"] },
        [summary, confirmation],
        0,
      ),
    ).toThrow();
  });
  it.each([
    "generated",
    "pending",
    "partially_delivered",
    "confirmed_delivered",
    "failed",
  ] as const)("rejects %s assistant speech", (deliveryStatus) => {
    expect(() =>
      validateClaimEvidence(
        claim,
        [{ ...turn, role: "assistant", deliveryStatus }],
        0,
      ),
    ).toThrow();
  });
  it("rejects system messages and incomplete input", () => {
    expect(() =>
      validateClaimEvidence(claim, [{ ...turn, role: "system" }], 0),
    ).toThrow();
    expect(() =>
      validateClaimEvidence(claim, [{ ...turn, finalTranscript: false }], 0),
    ).toThrow();
  });
  it("rejects missing, duplicate, ambiguous and out-of-scope evidence", () => {
    expect(() => validateClaimEvidence(claim, [], 0)).toThrow();
    expect(() =>
      validateClaimEvidence(
        { ...claim, sourceTurnIds: ["turn:1", "turn:1"] },
        [turn],
        0,
      ),
    ).toThrow();
    expect(() =>
      validateClaimEvidence(claim, [turn, { ...turn, role: "assistant" }], 0),
    ).toThrow();
    expect(() =>
      validateClaimEvidence(claim, [{ ...turn, projectId: "project:2" }], 0),
    ).toThrow();
    expect(() =>
      validateClaimEvidence(
        claim,
        [{ ...turn, interviewId: "interview:2" }],
        0,
      ),
    ).toThrow();
    expect(() => validateClaimEvidence(claim, [turn], 1)).toThrow();
  });
});

describe("existing lifecycle and artifact behavior", () => {
  it("does not preserve approval when a claim is edited", () => {
    expect(claimStatusAfterReview("approve")).toBe("approved");
    expect(claimStatusAfterReview("edit")).toBe("draft");
  });
  it("requires consent", () => {
    expect(validateTransition("awaiting_consent", "active", true).allowed).toBe(
      true,
    );
    expect(validateTransition("awaiting_consent", "active", false).code).toBe(
      "CONSENT_REQUIRED",
    );
    expect(validateTransition("created", "active", false).allowed).toBe(false);
    expect(validateTransition("completed", "completed").code).toBe(
      "TERMINAL_DUPLICATE",
    );
    expect(validateTransition("interrupted", "interrupted").code).toBe(
      "TERMINAL_DUPLICATE",
    );
    expect(validateTransition("connecting", "active", true).allowed).toBe(
      false,
    );
    expect(validateTransition("active", "processing", true).allowed).toBe(
      false,
    );
    expect(validateTransition("interrupted", "processing").allowed).toBe(true);
    expect(validateTransition("processing", "completed").allowed).toBe(false);
    expect(validateTransition("review_ready", "active", true).allowed).toBe(
      false,
    );
    expect(validateTerminalNotification("active", "completed").action).toBe(
      "close",
    );
    expect(
      validateTerminalNotification("interrupted", "interrupted").action,
    ).toBe("ignore");
    expect(validateTerminalNotification("processing", "failed").action).toBe(
      "ignore",
    );
    expect(
      validateTerminalNotification("review_ready", "completed").action,
    ).toBe("ignore");
  });
});
