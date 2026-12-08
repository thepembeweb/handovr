import { describe, expect, it } from "vitest";
import { calculateCoverage, DiscoveryDomainError } from "../src/coverage.js";
import { validateTransition } from "../src/lifecycle.js";
import {
  validateClaimEvidence,
  validateArtifactClaimReferences,
  shouldMarkArtifactStale,
  EvidencePolicyError,
} from "../src/evidence.js";
import { businessProcessDiscoveryProfile } from "../src/profile.js";

describe("business process coverage", () => {
  it("has stable profile weights totaling 100", () => {
    expect(
      businessProcessDiscoveryProfile.dimensions.reduce(
        (sum, item) => sum + item.weight,
        0,
      ),
    ).toBe(100);
  });
  it("calculates zero coverage", () => {
    expect(
      calculateCoverage([
        { dimensionId: "purpose", state: "unexplored", evidenceTurnIds: [] },
      ]),
    ).toBe(0);
  });
  it("calculates full coverage for addressed dimensions", () => {
    expect(
      calculateCoverage([
        {
          dimensionId: "purpose",
          state: "addressed",
          evidenceTurnIds: ["turn:1"],
        },
      ]),
    ).toBe(100);
  });
  it("calculates weighted partial coverage", () => {
    expect(
      calculateCoverage([
        {
          dimensionId: "activities",
          state: "partial",
          evidenceTurnIds: ["turn:1"],
        },
      ]),
    ).toBe(50);
  });
  it("excludes valid N/A dimensions", () => {
    expect(
      calculateCoverage([
        {
          dimensionId: "purpose",
          state: "addressed",
          evidenceTurnIds: ["turn:1"],
        },
        {
          dimensionId: "trigger",
          state: "not_applicable",
          evidenceTurnIds: ["turn:2"],
          reason: "No trigger for this process",
        },
      ]),
    ).toBe(100);
  });
  it("rejects N/A without evidence or reason", () => {
    expect(() =>
      calculateCoverage([
        {
          dimensionId: "trigger",
          state: "not_applicable",
          evidenceTurnIds: [],
        },
      ]),
    ).toThrow(DiscoveryDomainError);
  });
  it("returns undefined when every assessment is N/A", () => {
    expect(
      calculateCoverage([
        {
          dimensionId: "trigger",
          state: "not_applicable",
          evidenceTurnIds: ["turn:1"],
          reason: "No trigger",
        },
      ]),
    ).toBeUndefined();
  });
  it("rejects duplicate dimensions", () => {
    expect(() =>
      calculateCoverage([
        {
          dimensionId: "purpose",
          state: "addressed",
          evidenceTurnIds: ["turn:1"],
        },
        {
          dimensionId: "purpose",
          state: "partial",
          evidenceTurnIds: ["turn:2"],
        },
      ]),
    ).toThrow(/Duplicate/);
  });
});

describe("interview lifecycle", () => {
  it("allows consent and activation", () => {
    expect(validateTransition("awaiting_consent", "active", true).allowed).toBe(
      true,
    );
  });
  it("blocks activation before consent", () => {
    expect(validateTransition("awaiting_consent", "active", false).code).toBe(
      "CONSENT_REQUIRED",
    );
  });
  it("rejects invalid transition", () => {
    expect(validateTransition("created", "active", false).allowed).toBe(false);
  });
  it("handles duplicate terminal notifications", () => {
    expect(validateTransition("completed", "completed").code).toBe(
      "TERMINAL_DUPLICATE",
    );
  });
});

describe("evidence integrity", () => {
  const turns = [
    {
      id: "turn:1",
      projectId: "project:1",
      interviewId: "interview:1",
      finalTranscript: true,
    },
  ];
  it("accepts valid evidence", () => {
    expect(() =>
      validateClaimEvidence(
        {
          id: "claim:1",
          projectId: "project:1",
          interviewId: "interview:1",
          sourceTurnIds: ["turn:1"],
          revision: 0,
        },
        turns,
        0,
      ),
    ).not.toThrow();
  });
  it("rejects missing evidence", () => {
    expect(() =>
      validateClaimEvidence(
        {
          id: "claim:1",
          projectId: "project:1",
          interviewId: "interview:1",
          sourceTurnIds: [],
          revision: 0,
        },
        turns,
        0,
      ),
    ).toThrow(EvidencePolicyError);
  });
  it("rejects duplicate evidence", () => {
    expect(() =>
      validateClaimEvidence(
        {
          id: "claim:1",
          projectId: "project:1",
          interviewId: "interview:1",
          sourceTurnIds: ["turn:1", "turn:1"],
          revision: 0,
        },
        turns,
        0,
      ),
    ).toThrow(/Duplicate evidence/);
  });
  it("rejects cross-project evidence", () => {
    expect(() =>
      validateClaimEvidence(
        {
          id: "claim:1",
          projectId: "project:2",
          interviewId: "interview:1",
          sourceTurnIds: ["turn:1"],
          revision: 0,
        },
        turns,
        0,
      ),
    ).toThrow(/outside/);
  });
  it("validates artifact claim references", () => {
    expect(() =>
      validateArtifactClaimReferences(
        { artifactId: "artifact:1", claimIds: ["claim:1"] },
        [
          {
            id: "claim:1",
            projectId: "project:1",
            interviewId: "interview:1",
            sourceTurnIds: ["turn:1"],
            revision: 0,
          },
        ],
      ),
    ).not.toThrow();
  });
  it("marks artifacts stale after revisions", () => {
    expect(shouldMarkArtifactStale(1, 2, 1)).toBe(true);
  });
});
