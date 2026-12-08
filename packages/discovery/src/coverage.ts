import {
  businessProcessDiscoveryProfile,
  type DiscoveryDimensionId,
} from "./profile.js";

export type DimensionState =
  | "unexplored"
  | "partial"
  | "addressed"
  | "not_applicable";
export interface DimensionAssessment {
  dimensionId: DiscoveryDimensionId;
  state: DimensionState;
  evidenceTurnIds: string[];
  reason?: string;
}

export class DiscoveryDomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function calculateCoverage(
  assessments: DimensionAssessment[],
): number | undefined {
  const profileIds = new Set(
    businessProcessDiscoveryProfile.dimensions.map((item) => item.id),
  );
  if (
    new Set(assessments.map((item) => item.dimensionId)).size !==
    assessments.length
  ) {
    throw new DiscoveryDomainError(
      "DUPLICATE_DIMENSION",
      "Duplicate discovery dimensions are not allowed",
    );
  }

  const assessmentIds = new Set(assessments.map((item) => item.dimensionId));
  if (assessmentIds.size > businessProcessDiscoveryProfile.dimensions.length) {
    throw new DiscoveryDomainError(
      "UNKNOWN_DIMENSION",
      "Unknown discovery dimension",
    );
  }
  for (const assessment of assessments) {
    if (!profileIds.has(assessment.dimensionId)) {
      throw new DiscoveryDomainError(
        "UNKNOWN_DIMENSION",
        `Unknown discovery dimension: ${assessment.dimensionId}`,
      );
    }
    if (assessment.state === "not_applicable") {
      if (
        assessment.evidenceTurnIds.length === 0 ||
        !assessment.reason?.trim()
      ) {
        throw new DiscoveryDomainError(
          "NOT_APPLICABLE_MISSING_EVIDENCE",
          "N/A requires evidence and a reason",
        );
      }
    }
  }

  let numerator = 0;
  let denominator = 0;
  for (const dimension of businessProcessDiscoveryProfile.dimensions) {
    const assessment = assessments.find(
      (item) => item.dimensionId === dimension.id,
    );
    if (!assessment) continue;
    if (assessment.state === "not_applicable") continue;
    const score =
      assessment.state === "addressed"
        ? 1
        : assessment.state === "partial"
          ? 0.5
          : 0;
    numerator += dimension.weight * score;
    denominator += dimension.weight;
  }
  if (denominator === 0) return undefined;
  return (numerator / denominator) * 100;
}
