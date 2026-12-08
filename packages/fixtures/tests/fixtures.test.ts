import { describe, expect, it } from "vitest";
import {
  artifactSchema,
  conversationTurnSchema,
  discoveryStateSchema,
  interviewSchema,
  knowledgeClaimSchema,
  knowledgeGapSchema,
  participantSchema,
  potentialContradictionSchema,
  projectSchema,
} from "@handovr/contracts";
import {
  assertInterviewDiscoveryAllowed,
  calculateCoverage,
  prepareValidatedTurnChanges,
  readValidatedTurnApplication,
  validateArtifactAdmission,
  validateArtifactClaimReferences,
  validateClaimEvidence,
} from "@handovr/discovery";
import { supplierFixture } from "../src/index.js";

describe("synthetic supplier fixture", () => {
  it("passes domain schemas and evidence policies", () => {
    const project = projectSchema.parse(supplierFixture.project);
    const participant = participantSchema.parse(supplierFixture.participant);
    const interview = interviewSchema.parse(supplierFixture.interview);
    expect(assertInterviewDiscoveryAllowed(interview).interviewId).toBe(
      interview.id,
    );
    const turns = supplierFixture.turns.map((turn) =>
      conversationTurnSchema.parse(turn),
    );
    const claims = supplierFixture.claims.map((claim) =>
      knowledgeClaimSchema.parse(claim),
    );
    const discovery = discoveryStateSchema.parse(supplierFixture.discovery);
    const gaps = supplierFixture.gaps.map((gap) =>
      knowledgeGapSchema.parse(gap),
    );
    const contradiction = potentialContradictionSchema.parse(
      supplierFixture.contradiction,
    );
    const artifact = artifactSchema.parse(supplierFixture.artifact);
    expect(participant.projectId).toBe(project.id);
    expect(interview.participantId).toBe(participant.id);
    for (const claim of claims)
      validateClaimEvidence(claim, turns, claim.revision);
    expect(calculateCoverage(discovery, turns)).toBe(discovery.coverageScore);
    for (const id of contradiction.claimIds)
      expect(claims.some((claim) => claim.id === id)).toBe(true);
    validateArtifactClaimReferences(
      artifact,
      claims.map((claim) => ({ ...claim, superseded: false })),
      { turns, gaps, contradictions: [contradiction] },
    );
    validateArtifactAdmission(
      artifact,
      claims.map((claim) => ({ ...claim, superseded: false })),
      { turns, gaps, contradictions: [contradiction] },
    );
    const command = prepareValidatedTurnChanges(
      {
        newClaims: [
          {
            proposalRef: "proposal:sap",
            type: "control",
            statement: "Finance checks SAP for duplicates.",
            sourceTurnIds: ["turn:002"],
            confidence: 0.9,
          },
        ],
        confirmedClaimIds: [],
        potentialContradictions: [],
        newGaps: [],
        resolvedGaps: [],
        coverageUpdates: [],
        proposedNextAction: "continue",
        spokenResponse: "Continue.",
      },
      {
        project,
        interview,
        currentTurnId: "turn:003",
        idempotencyKey: "fixture:application",
        turns,
        claims,
        gaps,
        contradictions: [contradiction],
        discovery,
      },
      {
        now: () => "2026-12-08T09:04:00Z",
        generateId: (prefix) => `${prefix}:fixture-new`,
      },
    );
    expect(
      readValidatedTurnApplication(command).input.changes.discovery
        .coverageScore,
    ).toBe(7.5);
  });
});
