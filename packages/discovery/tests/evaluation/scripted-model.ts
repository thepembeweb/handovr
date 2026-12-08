import type {
  AnalyzeTurnResult,
  DimensionAssessment,
} from "@handovr/contracts";
import type {
  AnalysisContext,
  DiscoveryAnalysisModel,
} from "../../src/runtime.js";

export const scriptedModelVersion = "discovery-script-v1";

export const blankProposal = (): AnalyzeTurnResult => ({
  newClaims: [],
  confirmedClaimIds: [],
  potentialContradictions: [],
  newGaps: [],
  resolvedGaps: [],
  coverageUpdates: [],
  proposedNextAction: "continue",
  spokenResponse: "What happens next?",
});

type Script = (context: AnalysisContext["data"]) => AnalyzeTurnResult;
type Claim = AnalyzeTurnResult["newClaims"][number];
type Gap = AnalyzeTurnResult["newGaps"][number];

function claim(
  turnId: string,
  ref: string,
  type: Claim["type"],
  statement: string,
  uncertainty?: string,
): Claim {
  return {
    proposalRef: "proposal:" + ref,
    type,
    statement,
    sourceTurnIds: [turnId],
    confidence: 0.8,
    uncertainty,
  };
}

function assessments(
  turnId: string,
  addressed: DimensionAssessment["dimensionId"][],
  partial: DimensionAssessment["dimensionId"][] = [],
): DimensionAssessment[] {
  return [
    ...addressed.map((dimensionId) => ({
      dimensionId,
      state: "addressed" as const,
      evidenceTurnIds: [turnId],
    })),
    ...partial.map((dimensionId) => ({
      dimensionId,
      state: "partial" as const,
      evidenceTurnIds: [turnId],
    })),
  ];
}

function gap(
  dimensionId: Gap["dimensionId"],
  description: string,
  followUpQuestion: string,
  relatedClaimRefs: string[] = [],
  suggestedPriority: Gap["suggestedPriority"] = "high",
): Gap {
  return {
    dimensionId,
    description,
    followUpQuestion,
    suggestedPriority,
    relatedClaimRefs,
  };
}

function claimRef(context: AnalysisContext["data"], statement: string): string {
  const id = context.claims.find((item) => item.statement === statement)?.id;
  if (!id)
    throw new Error(
      "Expected persisted claim is missing from the analysis input",
    );
  return id;
}

const scripts: Record<string, readonly Script[]> = {
  "complete-process": [
    ({ currentTurn: { id } }) => ({
      ...blankProposal(),
      newClaims: [
        claim(
          id,
          "purpose",
          "fact",
          "Supplier onboarding enables Purchasing to place orders.",
        ),
        claim(
          id,
          "request",
          "process_step",
          "A requester submits a supplier form with tax and bank details.",
        ),
        claim(
          id,
          "duplicates",
          "control",
          "Finance checks SAP for duplicate suppliers.",
        ),
        claim(
          id,
          "record",
          "process_step",
          "Finance verifies bank details before creating the active supplier record.",
        ),
      ],
      coverageUpdates: assessments(id, [
        "purpose",
        "trigger",
        "inputs",
        "outputs",
        "activities",
        "actors",
        "dependencies",
        "controls",
      ]),
    }),
    ({ currentTurn: { id } }) => ({
      ...blankProposal(),
      newClaims: [
        claim(
          id,
          "exception",
          "exception",
          "Emergency supplier onboarding follows a distinct approval route.",
        ),
        claim(
          id,
          "dual",
          "business_rule",
          "Emergency supplier activation requires both Finance and Procurement approval.",
        ),
        claim(
          id,
          "expiry",
          "constraint",
          "Emergency supplier approval expires after 30 days.",
        ),
      ],
      newGaps: [
        gap(
          "ownership",
          "Responsibility for checking emergency approval expiry is unknown.",
          "Who checks when emergency approval expires?",
          ["proposal:expiry"],
          "critical",
        ),
      ],
      coverageUpdates: assessments(id, ["decisions", "rules", "exceptions"]),
    }),
    (context) => ({
      ...blankProposal(),
      newClaims: [
        claim(
          context.currentTurn.id,
          "older-expiry",
          "constraint",
          "An older instruction states that emergency supplier approval expires after 60 days.",
          "The SME does not know which instruction currently applies.",
        ),
      ],
      potentialContradictions: [
        {
          claimRefs: [
            claimRef(
              context,
              "Emergency supplier approval expires after 30 days.",
            ),
            "proposal:older-expiry",
          ],
          description:
            "The same emergency approval has reported expiry periods of 30 and 60 days.",
        },
      ],
    }),
  ],
  "vague-answer": [
    ({ currentTurn: { id } }) => ({
      ...blankProposal(),
      newGaps: [
        gap(
          "activities",
          "The processing steps are unspecified.",
          "What happens first?",
        ),
      ],
      coverageUpdates: assessments(id, [], ["activities"]),
      proposedNextAction: "request_clarification",
    }),
  ],
  "hidden-exception": [
    ({ currentTurn: { id } }) => ({
      ...blankProposal(),
      newClaims: [
        claim(
          id,
          "standard",
          "process_step",
          "Finance verifies standard request forms.",
        ),
        claim(
          id,
          "emergency",
          "exception",
          "Emergency requests follow a separate route.",
        ),
      ],
      newGaps: [
        gap(
          "exceptions",
          "The approver on the emergency route was unspecified.",
          "Who approves release on the emergency route?",
          ["proposal:emergency"],
        ),
      ],
      coverageUpdates: assessments(id, ["actors"], ["exceptions"]),
    }),
    ({ currentTurn: { id }, gaps }) => ({
      ...blankProposal(),
      newClaims: [
        claim(
          id,
          "approver",
          "business_rule",
          "The duty manager approves release for emergency requests.",
        ),
      ],
      resolvedGaps: gaps.map((item) => ({
        gapId: item.id,
        supportingClaimRefs: ["proposal:approver"],
      })),
      coverageUpdates: assessments(id, ["exceptions", "rules"]),
    }),
  ],
  "missing-approval": [
    ({ currentTurn: { id } }) => ({
      ...blankProposal(),
      newClaims: [
        claim(
          id,
          "invoice",
          "process_step",
          "Finance checks the invoice before payment.",
        ),
      ],
      newGaps: [
        gap(
          "decisions",
          "The invoice payment approver is unknown.",
          "Who approves the invoice for payment?",
          ["proposal:invoice"],
        ),
      ],
      coverageUpdates: assessments(id, [], ["activities"]),
    }),
    () => blankProposal(),
  ],
  "contradictory-durations": [
    ({ currentTurn: { id } }) => ({
      ...blankProposal(),
      newClaims: [
        claim(
          id,
          "expiry",
          "constraint",
          "Temporary authorization expires after 30 days.",
        ),
      ],
      coverageUpdates: assessments(id, ["rules"]),
    }),
    (context) => ({
      ...blankProposal(),
      newClaims: [
        claim(
          context.currentTurn.id,
          "policy",
          "constraint",
          "Written policy says the same temporary authorization expires after 14 days.",
        ),
      ],
      potentialContradictions: [
        {
          claimRefs: [
            claimRef(context, "Temporary authorization expires after 30 days."),
            "proposal:policy",
          ],
          description:
            "Temporary authorization expiry conflicts between 30 and 14 days.",
        },
      ],
    }),
  ],
  "unsupported-business-rule": [
    () => ({
      ...blankProposal(),
      newClaims: [
        claim(
          "turn:missing",
          "fake",
          "business_rule",
          "Invoices require three approvals.",
        ),
      ],
    }),
  ],
  "expense-approval": [
    ({ currentTurn: { id } }) => ({
      ...blankProposal(),
      newClaims: [
        claim(
          id,
          "receipts",
          "business_rule",
          "Travelers must submit receipts for travel expenses.",
        ),
        claim(
          id,
          "manager",
          "process_step",
          "Managers approve travel expenses.",
        ),
        claim(id, "finance", "control", "Finance validates receipts."),
        claim(
          id,
          "missing",
          "exception",
          "Reports without receipts go to the Finance exception queue.",
        ),
      ],
      coverageUpdates: assessments(
        id,
        ["inputs", "activities", "actors", "decisions", "rules", "exceptions"],
        ["controls"],
      ),
    }),
  ],
  "incident-management": [
    ({ currentTurn: { id } }) => ({
      ...blankProposal(),
      newClaims: [
        claim(
          id,
          "alert",
          "fact",
          "A monitoring alert triggers incident management.",
        ),
        claim(
          id,
          "severity",
          "decision",
          "The duty manager assigns incident severity.",
        ),
        claim(
          id,
          "escalation",
          "business_rule",
          "The duty manager escalates critical incidents to the incident commander.",
        ),
        claim(
          id,
          "verification",
          "control",
          "The incident commander verifies recovery.",
        ),
        claim(
          id,
          "review",
          "process_step",
          "The team conducts a review after service is restored.",
        ),
      ],
      coverageUpdates: assessments(
        id,
        ["trigger", "activities", "actors", "decisions"],
        ["rules", "controls"],
      ),
    }),
  ],
};

export function scriptedModel(
  scenarioId: string,
  invoked: () => void,
): DiscoveryAnalysisModel {
  let next = 0;
  return {
    modelId: scriptedModelVersion,
    async analyzeTurn(context, signal) {
      invoked();
      if (signal.aborted) return { ok: false, category: "cancelled" };
      const script = scripts[scenarioId]?.[next++];
      if (!script) return { ok: false, category: "provider_unavailable" };
      return { ok: true, value: script(context.data) };
    },
  };
}
