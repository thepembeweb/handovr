import { describe, expect, it } from "vitest";
import {
  domainIdSchema,
  timestampSchema,
  revisionSchema,
  structuredErrorSchema,
} from "../src/index.js";
import { projectSchema } from "../src/projects.js";
import { interviewSchema } from "../src/interviews.js";
import { knowledgeClaimSchema } from "../src/claims.js";
import { artifactSchema } from "../src/artifacts.js";
import { analyzeTurnResultSchema } from "../src/model.js";

const timestamp = "2026-12-08T09:00:00Z";

describe("common contracts", () => {
  it("validates identifiers, timestamps and revisions", () => {
    expect(domainIdSchema.parse("project:one")).toBe("project:one");
    expect(timestampSchema.parse(timestamp)).toBe(timestamp);
    expect(revisionSchema.parse(0)).toBe(0);
  });
  it("rejects malformed identifiers, timestamps and revisions", () => {
    expect(() => domainIdSchema.parse("not-an-id")).toThrow();
    expect(() => timestampSchema.parse("yesterday")).toThrow();
    expect(() => revisionSchema.parse(-1)).toThrow();
  });
  it("validates structured errors", () => {
    expect(
      structuredErrorSchema.parse({ code: "NOT_FOUND", message: "Missing" }),
    ).toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("domain contracts", () => {
  it("validates a project", () => {
    expect(
      projectSchema.parse({
        id: "project:one",
        name: "One",
        objective: { statement: "Discover process" },
        discoveryProfileId: "business-process-v1",
        status: "draft",
        creatorId: "user:manager",
        createdAt: timestamp,
        updatedAt: timestamp,
        revision: 0,
      }).name,
    ).toBe("One");
  });

  describe("model authority boundary", () => {
    const proposal = {
      proposalRef: "proposal:one",
      type: "fact",
      statement: "A fact",
      sourceTurnIds: ["turn:one"],
      confidence: 0.9,
    };
    const result = {
      newClaims: [proposal],
      confirmedClaimIds: ["claim:one"],
      potentialContradictions: [],
      newGaps: [],
      resolvedGaps: [],
      coverageUpdates: [],
      proposedNextAction: "continue",
      spokenResponse: "Continue.",
    };
    it("accepts proposals and conversational confirmation without approval", () => {
      expect(analyzeTurnResultSchema.parse(result).confirmedClaimIds).toEqual([
        "claim:one",
      ]);
    });
    it.each([
      { reviewStatus: "approved" },
      { id: "claim:one" },
      { projectId: "project:one" },
      { interviewId: "interview:one" },
      { revision: 1 },
    ])("rejects server-owned claim field %o", (extra) => {
      expect(
        analyzeTurnResultSchema.safeParse({
          ...result,
          newClaims: [{ ...proposal, ...extra }],
        }).success,
      ).toBe(false);
    });
    it("rejects resolution and other nested authority", () => {
      expect(
        analyzeTurnResultSchema.safeParse({
          ...result,
          newGaps: [
            {
              dimensionId: "purpose",
              description: "Missing",
              followUpQuestion: "Why?",
              suggestedPriority: "high",
              relatedClaimRefs: [],
              status: "resolved",
            },
          ],
        }).success,
      ).toBe(false);
      expect(
        analyzeTurnResultSchema.safeParse({
          ...result,
          potentialContradictions: [
            {
              claimRefs: ["claim:one", "proposal:one"],
              description: "Conflict",
              resolutionStatus: "resolved",
            },
          ],
        }).success,
      ).toBe(false);
      expect(
        analyzeTurnResultSchema.safeParse({
          ...result,
          coverageUpdates: [
            {
              dimensionId: "purpose",
              state: "addressed",
              evidenceTurnIds: ["turn:one"],
              score: 100,
            },
          ],
        }).success,
      ).toBe(false);
      expect(
        analyzeTurnResultSchema.safeParse({ ...result, coverageScore: 100 })
          .success,
      ).toBe(false);
      expect(
        analyzeTurnResultSchema.safeParse({
          ...result,
          newGaps: [
            {
              dimensionId: "purpose",
              description: "Missing",
              followUpQuestion: "Why?",
              suggestedPriority: "high",
              relatedClaimRefs: ["proposal:missing"],
            },
          ],
        }).success,
      ).toBe(false);
    });
  });
  it("requires max duration to be at least default duration", () => {
    expect(() =>
      interviewSchema.parse({
        id: "interview:one",
        projectId: "project:one",
        participantId: "participant:one",
        status: "created",
        consentStatus: "pending",
        invitation: {
          id: "invitation:one",
          interviewId: "interview:one",
          participantId: "participant:one",
          expiresAt: timestamp,
          isLocked: false,
          failedAttempts: 0,
        },
        defaultDurationSeconds: 900,
        maxDurationSeconds: 300,
        revision: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
      }),
    ).toThrow();
  });
  it("requires evidence for asserted claims", () => {
    expect(() =>
      knowledgeClaimSchema.parse({
        id: "claim:one",
        projectId: "project:one",
        interviewId: "interview:one",
        type: "fact",
        statement: "A fact",
        sourceTurnIds: [],
        confidence: 0.8,
        reviewStatus: "draft",
        revision: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
      }),
    ).toThrow();
  });
  it("validates discriminated artifact types", () => {
    expect(
      artifactSchema.parse({
        id: "artifact:one",
        type: "knowledge_document",
        projectId: "project:one",
        interviewId: "interview:one",
        version: 1,
        claimDependencies: [{ claimId: "claim:one", claimRevision: 0 }],
        reviewStatus: "draft",
        generation: { generatedAt: timestamp },
        staleness: { stale: false },
        createdAt: timestamp,
        updatedAt: timestamp,
        sections: [
          {
            content: "Document",
            support: "direct",
            sourceClaimIds: ["claim:one"],
          },
        ],
      }).type,
    ).toBe("knowledge_document");
  });
  it("rejects unknown artifact types", () => {
    expect(() => artifactSchema.parse({ type: "unknown" })).toThrow();
  });
  it("validates structured model output", () => {
    expect(
      analyzeTurnResultSchema.parse({
        newClaims: [],
        confirmedClaimIds: [],
        potentialContradictions: [],
        newGaps: [],
        resolvedGaps: [],
        coverageUpdates: [],
        proposedNextAction: "continue",
        spokenResponse: "Continue.",
      }).proposedNextAction,
    ).toBe("continue");
  });
});
