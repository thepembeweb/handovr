import type {
  Project,
  Participant,
  ConversationTurn,
  KnowledgeClaim,
  DiscoveryState,
  KnowledgeGap,
  PotentialContradiction,
  Artifact,
} from "@handovr/contracts";

export const supplierFixture = {
  project: {
    id: "project:supplier-onboarding",
    name: "Supplier onboarding",
    objective: {
      statement: "Document the supplier onboarding process",
      successCriteria: ["Capture approvals", "Capture exceptions"],
    },
    discoveryProfileId: "business-process-v1",
    status: "active",
    creatorId: "user:knowledge-manager",
    participants: [],
    createdAt: "2026-12-08T09:00:00Z",
    updatedAt: "2026-12-08T09:00:00Z",
    revision: 0,
  } satisfies Project,
  participant: {
    id: "participant:supplier-sme",
    projectId: "project:supplier-onboarding",
    displayName: "Synthetic Supplier SME",
    role: "invited_sme",
    accountRequired: false,
    createdAt: "2026-12-08T09:00:00Z",
  } satisfies Participant,
  turns: [
    {
      id: "turn:001",
      interviewId: "interview:supplier-001",
      projectId: "project:supplier-onboarding",
      sequence: 1,
      role: "assistant",
      text: "What starts supplier onboarding?",
      timestamp: "2026-12-08T09:01:00Z",
      finalTranscript: true,
      interrupted: false,
    },
    {
      id: "turn:002",
      interviewId: "interview:supplier-001",
      projectId: "project:supplier-onboarding",
      sequence: 2,
      role: "user",
      text: "A requester submits a supplier onboarding request.",
      timestamp: "2026-12-08T09:01:30Z",
      finalTranscript: true,
      interrupted: false,
    },
  ] satisfies ConversationTurn[],
  claims: [
    {
      id: "claim:sap-duplicate",
      projectId: "project:supplier-onboarding",
      interviewId: "interview:supplier-001",
      type: "control",
      statement: "Finance verifies whether SAP contains a duplicate supplier.",
      sourceTurnIds: ["turn:002"],
      confidence: 0.95,
      reviewStatus: "draft",
      revision: 0,
      createdAt: "2026-12-08T09:02:00Z",
      updatedAt: "2026-12-08T09:02:00Z",
    },
  ] satisfies KnowledgeClaim[],
  discovery: {
    projectId: "project:supplier-onboarding",
    interviewId: "interview:supplier-001",
    profileId: "business-process-v1",
    profileVersion: "1",
    assessments: [
      {
        dimensionId: "purpose",
        state: "addressed",
        evidenceTurnIds: ["turn:002"],
        reason: "Purpose stated by participant",
      },
      {
        dimensionId: "trigger",
        state: "partial",
        evidenceTurnIds: ["turn:002"],
      },
      { dimensionId: "exceptions", state: "unexplored", evidenceTurnIds: [] },
    ],
    coverageScore: 8,
    revision: 0,
    updatedAt: "2026-12-08T09:02:00Z",
  } satisfies DiscoveryState,
  gaps: [
    {
      id: "gap:monitoring-owner",
      projectId: "project:supplier-onboarding",
      interviewId: "interview:supplier-001",
      dimensionId: "ownership",
      description:
        "No owner is known for monitoring the 30-day supplier expiry.",
      followUpQuestion: "Who owns monitoring supplier expiry after approval?",
      priority: "critical",
      relatedClaimIds: ["claim:sap-duplicate"],
      resolvingClaimIds: [],
      status: "open",
      revision: 0,
      createdAt: "2026-12-08T09:03:00Z",
      updatedAt: "2026-12-08T09:03:00Z",
    },
  ] satisfies KnowledgeGap[],
  contradiction: {
    id: "contradiction:expiry",
    projectId: "project:supplier-onboarding",
    interviewId: "interview:supplier-001",
    claimIds: ["claim:sap-duplicate", "claim:expiry"],
    description:
      "Synthetic example only: one description suggests expiry differs from the stated 30-day period.",
    resolutionStatus: "open",
    createdAt: "2026-12-08T09:03:00Z",
    updatedAt: "2026-12-08T09:03:00Z",
  } satisfies PotentialContradiction,
};

export const expenseApprovalFixture = {
  projectName: "Expense approval",
  facts: ["A manager approves expenses", "Exceptions require Finance review"],
};

export const incidentManagementFixture = {
  projectName: "Incident management",
  facts: [
    "An incident starts at detection",
    "Critical incidents require escalation",
  ],
};
