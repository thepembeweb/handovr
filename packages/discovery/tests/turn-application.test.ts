import { describe, expect, it, vi } from "vitest";
import {
  prepareValidatedTurnChanges,
  readValidatedTurnApplication,
  validateTurnApplicationPreconditions,
  type AuthoritativeTurnContext,
} from "../src/turn-application.js";

const time = "2026-12-08T09:01:00Z";
const consentTime = "2026-12-08T09:00:00Z";
const createdTime = "2026-12-08T08:59:00Z";
const scope = { projectId: "project:one", interviewId: "interview:one" };
const turn = {
  id: "turn:one",
  ...scope,
  sequence: 1,
  role: "user" as const,
  text: "A statement",
  timestamp: time,
  finalTranscript: true,
  interrupted: false,
};
const claim = {
  id: "claim:existing",
  ...scope,
  type: "fact" as const,
  statement: "Existing fact",
  sourceTurnIds: [turn.id],
  confidence: 1,
  reviewStatus: "approved" as const,
  revision: 2,
  createdAt: time,
  updatedAt: time,
};
const gap = {
  id: "gap:existing",
  ...scope,
  dimensionId: "purpose" as const,
  description: "Missing",
  followUpQuestion: "Why?",
  priority: "high" as const,
  relatedClaimIds: [],
  resolvingClaimIds: [],
  status: "open" as const,
  revision: 1,
  createdAt: time,
  updatedAt: time,
};
const preConsentInterview = {
  id: scope.interviewId,
  projectId: scope.projectId,
  participantId: "participant:one",
  status: "created" as const,
  consentStatus: "pending" as const,
  invitation: {
    id: "invitation:one",
    interviewId: scope.interviewId,
    participantId: "participant:one",
    expiresAt: time,
    isLocked: false,
    failedAttempts: 0,
  },
  defaultDurationSeconds: 30,
  maxDurationSeconds: 30,
  revision: 4,
  createdAt: createdTime,
  updatedAt: time,
};
const consent = {
  participantId: "participant:one",
  interviewId: scope.interviewId,
  disclosureVersion: "v1",
  consentedAt: consentTime,
  scopeAccepted: true,
  revision: 0,
};
const context: AuthoritativeTurnContext = {
  project: {
    id: scope.projectId,
    name: "One",
    objective: { statement: "Discover", successCriteria: [] },
    discoveryProfileId: "business-process-v1",
    status: "active",
    creatorId: "user:one",
    participants: [],
    revision: 0,
    createdAt: createdTime,
    updatedAt: time,
  },
  interview: {
    ...preConsentInterview,
    status: "active",
    consentStatus: "granted",
    consentDisclosureVersion: "v1",
    consentRecord: consent,
  },
  currentTurnId: turn.id,
  idempotencyKey: "apply:one",
  turns: [turn],
  claims: [claim],
  gaps: [gap],
  contradictions: [],
  discovery: {
    ...scope,
    profileId: "business-process-v1",
    profileVersion: "1",
    assessments: [],
    coverageScore: 100,
    revision: 3,
    updatedAt: time,
  },
};
const proposedClaim = {
  proposalRef: "proposal:new",
  type: "fact",
  statement: "Fact",
  sourceTurnIds: [turn.id],
  confidence: 0.9,
  uncertainty: "Uncertain",
};
const proposal = {
  newClaims: [proposedClaim],
  confirmedClaimIds: [],
  potentialContradictions: [],
  newGaps: [],
  resolvedGaps: [],
  coverageUpdates: [
    { dimensionId: "purpose", state: "addressed", evidenceTurnIds: [turn.id] },
  ],
  proposedNextAction: "continue",
  spokenResponse: "Continue.",
};
const deps = () => {
  let next = 0;
  return {
    now: () => time,
    generateId: (prefix: "claim" | "gap" | "contradiction") =>
      `${prefix}:generated-${++next}`,
  };
};
const prepare = (p: unknown = proposal, c = context) =>
  prepareValidatedTurnChanges(p, c, deps());

describe("authoritative turn application", () => {
  it("rejects discovery before interview admission and consent", () => {
    expect(() =>
      prepare(proposal, { ...context, interview: preConsentInterview }),
    ).toThrow();
  });
  it.each([
    ["created", preConsentInterview],
    ["connecting", { ...preConsentInterview, status: "connecting" }],
    [
      "awaiting consent",
      { ...preConsentInterview, status: "awaiting_consent" },
    ],
    [
      "awaiting activation",
      { ...context.interview, status: "awaiting_consent" },
    ],
    ["completed", { ...context.interview, status: "completed" }],
    ["interrupted", { ...context.interview, status: "interrupted" }],
    ["processing", { ...context.interview, status: "processing" }],
    ["review ready", { ...context.interview, status: "review_ready" }],
    ["failed", { ...context.interview, status: "failed" }],
    ["cancelled", { ...context.interview, status: "cancelled" }],
    ["pending", { ...context.interview, consentStatus: "pending" }],
    ["declined", { ...context.interview, consentStatus: "declined" }],
    ["withdrawn", { ...context.interview, consentStatus: "withdrawn" }],
    [
      "missing record",
      {
        ...preConsentInterview,
        status: "active",
        consentStatus: "granted",
        consentDisclosureVersion: "v1",
      },
    ],
    [
      "missing disclosure",
      {
        ...preConsentInterview,
        status: "active",
        consentStatus: "granted",
        consentRecord: consent,
      },
    ],
    [
      "wrong participant",
      {
        ...context.interview,
        consentRecord: { ...consent, participantId: "participant:other" },
      },
    ],
    [
      "wrong interview",
      {
        ...context.interview,
        consentRecord: { ...consent, interviewId: "interview:other" },
      },
    ],
    [
      "wrong disclosure",
      {
        ...context.interview,
        consentRecord: { ...consent, disclosureVersion: "v2" },
      },
    ],
    [
      "unaccepted scope",
      {
        ...context.interview,
        consentRecord: { ...consent, scopeAccepted: false },
      },
    ],
  ] as const)(
    "rejects %s without allocating identifiers",
    (_case, interview) => {
      const generateId = vi.fn(
        (prefix: "claim" | "gap" | "contradiction") => `${prefix}:allocated`,
      );
      expect(() =>
        prepareValidatedTurnChanges(
          {
            ...proposal,
            newGaps: [
              {
                dimensionId: "purpose",
                description: "Missing",
                followUpQuestion: "Why?",
                suggestedPriority: "high",
                relatedClaimRefs: [],
              },
            ],
            potentialContradictions: [
              {
                claimRefs: [claim.id, "proposal:new"],
                description: "Conflict",
              },
            ],
          },
          { ...context, interview },
          { now: () => time, generateId },
        ),
      ).toThrow();
      expect(generateId).not.toHaveBeenCalled();
    },
  );
  it("uses parsed instants for the current turn's consent boundary", () => {
    expect(() =>
      prepare(proposal, {
        ...context,
        turns: [{ ...turn, timestamp: "2026-12-08T10:59:59+02:00" }],
      }),
    ).toThrow();
    expect(() =>
      prepare(proposal, {
        ...context,
        turns: [{ ...turn, timestamp: "2026-12-08T04:01:00-05:00" }],
      }),
    ).not.toThrow();
    expect(() =>
      prepare(proposal, {
        ...context,
        turns: [{ ...turn, timestamp: consentTime }],
      }),
    ).not.toThrow();
  });
  it("rejects pre-consent evidence in claims and coverage", () => {
    const earlier = {
      ...turn,
      id: "turn:before",
      timestamp: "2026-12-08T08:59:59Z",
    };
    const withEarlier = { ...context, turns: [earlier, turn] };
    expect(() =>
      prepare(
        {
          ...proposal,
          newClaims: [{ ...proposedClaim, sourceTurnIds: [earlier.id] }],
        },
        withEarlier,
      ),
    ).toThrow();
    for (const state of ["partial", "addressed", "not_applicable"]) {
      expect(() =>
        prepare(
          {
            ...proposal,
            newClaims: [],
            coverageUpdates: [
              {
                dimensionId: "purpose",
                state,
                evidenceTurnIds: [earlier.id],
                reason: "Not applicable",
              },
            ],
          },
          withEarlier,
        ),
      ).toThrow();
    }
    expect(() =>
      prepare(proposal, {
        ...withEarlier,
        discovery: {
          ...context.discovery,
          assessments: [
            {
              dimensionId: "trigger",
              state: "addressed",
              evidenceTurnIds: [earlier.id],
            },
          ],
        },
      }),
    ).toThrow();
  });
  it("rejects pre-consent existing claim evidence for confirmation, resolution and contradiction", () => {
    const earlier = {
      ...turn,
      id: "turn:before",
      timestamp: "2026-12-08T08:59:59Z",
    };
    const withEarlier = {
      ...context,
      turns: [earlier, turn],
      claims: [{ ...claim, sourceTurnIds: [earlier.id] }],
    };
    for (const changes of [
      { confirmedClaimIds: [claim.id] },
      { resolvedGaps: [{ gapId: gap.id, supportingClaimRefs: [claim.id] }] },
      {
        potentialContradictions: [
          { claimRefs: [claim.id, "proposal:new"], description: "Conflict" },
        ],
      },
    ])
      expect(() => prepare({ ...proposal, ...changes }, withEarlier)).toThrow();
  });
  it("rechecks lifecycle and consent changes even with an unchanged interview revision", () => {
    const command = prepare();
    expect(() =>
      validateTurnApplicationPreconditions(command, context),
    ).not.toThrow();
    for (const interview of [
      { ...context.interview, status: "completed" as const },
      { ...context.interview, status: "interrupted" as const },
      { ...context.interview, consentStatus: "withdrawn" as const },
      {
        ...preConsentInterview,
        status: "active" as const,
        consentStatus: "granted" as const,
        consentDisclosureVersion: "v1",
      },
      {
        ...context.interview,
        consentRecord: { ...consent, scopeAccepted: false },
      },
      {
        ...context.interview,
        consentRecord: { ...consent, consentedAt: "2026-12-08T09:00:30Z" },
      },
      {
        ...context.interview,
        consentDisclosureVersion: "v2",
        consentRecord: { ...consent, disclosureVersion: "v2" },
      },
    ]) {
      expect(interview.revision).toBe(context.interview.revision);
      expect(() =>
        validateTurnApplicationPreconditions(command, {
          ...context,
          interview,
        }),
      ).toThrow();
    }
  });
  it("prepares scoped claims and deterministic coverage with trusted authority", () => {
    const data = readValidatedTurnApplication(prepare());
    expect(data.input.changes.claims[0]).toMatchObject({
      id: "claim:generated-1",
      revision: 0,
      reviewStatus: "draft",
      uncertainty: "Uncertain",
    });
    expect(data.input.changes.discovery.coverageScore).toBe(5);
    expect(data.expectedDiscoveryRevision).toBe(3);
    expect(data.input.expectedInterviewRevision).toBe(4);
  });
  it("rejects model-owned authority", () => {
    expect(() =>
      prepare({
        ...proposal,
        newClaims: [{ ...proposedClaim, reviewStatus: "approved" }],
      }),
    ).toThrow();
  });
  it.each([
    ["missing", ["turn:missing"], context.turns],
    ["duplicate", [turn.id, turn.id], context.turns],
    ["assistant", [turn.id], [{ ...turn, role: "assistant" as const }]],
    ["incomplete", [turn.id], [{ ...turn, finalTranscript: false }]],
    ["cross-project", [turn.id], [{ ...turn, projectId: "project:other" }]],
    [
      "cross-interview",
      [turn.id],
      [{ ...turn, interviewId: "interview:other" }],
    ],
    ["ambiguous", [turn.id], [turn, turn]],
  ] as const)("rejects %s source evidence", (_name, ids, turns) => {
    expect(() =>
      prepare(
        { ...proposal, newClaims: [{ ...proposedClaim, sourceTurnIds: ids }] },
        { ...context, turns },
      ),
    ).toThrow();
  });
  it("keeps confirmation uncommitted and rejects unknown claims", () => {
    const data = readValidatedTurnApplication(
      prepare({ ...proposal, confirmedClaimIds: [claim.id] }),
    );
    expect(data.uncommittedConfirmations).toEqual([claim.id]);
    expect(data.input.changes.claims).toHaveLength(1);
    expect(claim.reviewStatus).toBe("approved");
    expect(() =>
      prepare({ ...proposal, confirmedClaimIds: ["claim:missing"] }),
    ).toThrow();
  });
  it("resolves temporary claim references in gaps, contradictions and resolutions", () => {
    const data = readValidatedTurnApplication(
      prepare({
        ...proposal,
        newGaps: [
          {
            dimensionId: "purpose",
            description: "Gap",
            followUpQuestion: "Why?",
            suggestedPriority: "high",
            relatedClaimRefs: ["proposal:new"],
          },
        ],
        potentialContradictions: [
          {
            claimRefs: ["proposal:new", claim.id],
            description: "Potential conflict",
          },
        ],
        resolvedGaps: [
          { gapId: gap.id, supportingClaimRefs: ["proposal:new"] },
        ],
      }),
    );
    expect(data.input.changes.gaps[0]?.relatedClaimIds).toEqual([
      "claim:generated-1",
    ]);
    expect(data.input.changes.gaps[1]).toMatchObject({
      status: "resolved",
      revision: 2,
      resolvingClaimIds: ["claim:generated-1"],
    });
    expect(data.input.changes.contradictions[0]).toMatchObject({
      claimIds: ["claim:generated-1", claim.id],
      resolutionStatus: "open",
    });
  });
  it("rejects unresolved and duplicate temporary references", () => {
    expect(() =>
      prepare({
        ...proposal,
        newGaps: [
          {
            dimensionId: "purpose",
            description: "Gap",
            followUpQuestion: "Why?",
            suggestedPriority: "high",
            relatedClaimRefs: ["proposal:missing"],
          },
        ],
      }),
    ).toThrow();
    expect(() =>
      prepare({
        ...proposal,
        potentialContradictions: [
          {
            claimRefs: ["proposal:new", "proposal:new"],
            description: "Conflict",
          },
        ],
      }),
    ).toThrow();
    expect(() =>
      prepare({ ...proposal, newClaims: [proposedClaim, proposedClaim] }),
    ).toThrow();
    expect(() =>
      prepareValidatedTurnChanges(proposal, context, {
        now: () => time,
        generateId: () => claim.id,
      }),
    ).toThrow();
  });
  it("rejects invalid gap resolutions", () => {
    const resolution = { gapId: gap.id, supportingClaimRefs: [claim.id] };
    expect(() =>
      prepare({
        ...proposal,
        resolvedGaps: [{ ...resolution, gapId: "gap:missing" }],
      }),
    ).toThrow();
    expect(() =>
      prepare(
        { ...proposal, resolvedGaps: [resolution] },
        { ...context, gaps: [{ ...gap, projectId: "project:other" }] },
      ),
    ).toThrow();
    expect(() =>
      prepare({
        ...proposal,
        resolvedGaps: [{ ...resolution, supportingClaimRefs: [] }],
      }),
    ).toThrow();
    expect(() =>
      prepare(
        { ...proposal, resolvedGaps: [resolution] },
        { ...context, gaps: [{ ...gap, status: "closed" }] },
      ),
    ).toThrow();
  });
  it("rejects invalid coverage and does not trust a supplied score", () => {
    expect(() =>
      prepare({
        ...proposal,
        coverageUpdates: [
          { dimensionId: "purpose", state: "addressed", evidenceTurnIds: [] },
        ],
      }),
    ).toThrow();
    expect(() =>
      prepare({
        ...proposal,
        coverageUpdates: [
          proposal.coverageUpdates[0],
          proposal.coverageUpdates[0],
        ],
      }),
    ).toThrow();
    expect(
      readValidatedTurnApplication(
        prepare({ ...proposal, newClaims: [], coverageUpdates: [] }),
      ).input.changes.discovery.coverageScore,
    ).toBe(0);
    expect(() => prepare({ ...proposal, coverageScore: 100 })).toThrow();
  });
  it("prevents reconstruction and mutation of validated commands", () => {
    const command = prepare();
    const copy = readValidatedTurnApplication(command);
    copy.input.changes.claims[0]!.reviewStatus = "approved";
    copy.expectedConsentRecord.scopeAccepted = false;
    expect(
      readValidatedTurnApplication(command).input.changes.claims[0]
        ?.reviewStatus,
    ).toBe("draft");
    expect(
      readValidatedTurnApplication(command).expectedConsentRecord.scopeAccepted,
    ).toBe(true);
    expect(() =>
      readValidatedTurnApplication(JSON.parse(JSON.stringify(command))),
    ).toThrow();
    const fabricated = Object.create(Object.getPrototypeOf(command));
    expect(() => readValidatedTurnApplication(fabricated)).toThrow();
  });
  it("rejects stale preconditions", () => {
    const command = prepare();
    expect(() =>
      validateTurnApplicationPreconditions(command, context),
    ).not.toThrow();
    expect(() =>
      validateTurnApplicationPreconditions(command, {
        ...context,
        interview: { ...context.interview, revision: 5 },
      }),
    ).toThrow();
    expect(() =>
      validateTurnApplicationPreconditions(command, {
        ...context,
        claims: [{ ...claim, revision: 3 }],
      }),
    ).toThrow();
    expect(() =>
      validateTurnApplicationPreconditions(command, {
        ...context,
        discovery: { ...context.discovery, revision: 4 },
      }),
    ).toThrow();
    expect(() =>
      validateTurnApplicationPreconditions(command, {
        ...context,
        turns: [{ ...turn, finalTranscript: false }],
      }),
    ).toThrow();
    expect(() =>
      validateTurnApplicationPreconditions(command, {
        ...context,
        turns: [{ ...turn, text: "Changed after preparation" }],
      }),
    ).toThrow();
    const second = { ...claim, id: "claim:second" };
    const contradiction = {
      id: "contradiction:one",
      ...scope,
      claimIds: [claim.id, second.id],
      description: "Conflict",
      resolutionStatus: "open" as const,
      createdAt: time,
      updatedAt: time,
    };
    const withContradiction = {
      ...context,
      claims: [claim, second],
      contradictions: [contradiction],
    };
    const issued = prepare(proposal, withContradiction);
    expect(() =>
      validateTurnApplicationPreconditions(issued, {
        ...withContradiction,
        contradictions: [{ ...contradiction, resolutionStatus: "dismissed" }],
      }),
    ).toThrow();
  });
});
