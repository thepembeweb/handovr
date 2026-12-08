import { z } from "zod";
import {
  dimensionAssessmentSchema,
  domainIdSchema,
  type DimensionAssessment,
} from "@handovr/contracts";
import { businessProcessDiscoveryProfile } from "./profile.js";
import { validateSourceTurns, type TurnRef } from "./evidence.js";

export class DiscoveryDomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const coverageInputSchema = z.object({
  projectId: domainIdSchema,
  interviewId: domainIdSchema,
  assessments: z.array(dimensionAssessmentSchema),
});

export function calculateCoverage(
  input: {
    projectId: string;
    interviewId: string;
    assessments: DimensionAssessment[];
  },
  turns: readonly TurnRef[],
): number | undefined {
  const { projectId, interviewId, assessments } =
    coverageInputSchema.parse(input);
  if (
    new Set(assessments.map((item) => item.dimensionId)).size !==
    assessments.length
  ) {
    throw new DiscoveryDomainError(
      "DUPLICATE_DIMENSION",
      "Duplicate discovery dimensions are not allowed",
    );
  }
  for (const assessment of assessments) {
    if (assessment.state === "not_applicable" && !assessment.reason?.trim()) {
      throw new DiscoveryDomainError(
        "NOT_APPLICABLE_MISSING_REASON",
        "N/A requires a reason",
      );
    }
    if (
      assessment.state !== "unexplored" ||
      assessment.evidenceTurnIds.length > 0
    ) {
      validateSourceTurns(
        { projectId, interviewId },
        assessment.evidenceTurnIds,
        turns,
      );
    }
  }
  let numerator = 0;
  let denominator = 0;
  for (const dimension of businessProcessDiscoveryProfile.dimensions) {
    const assessment = assessments.find(
      (item) => item.dimensionId === dimension.id,
    );
    if (assessment?.state === "not_applicable") continue;
    denominator += dimension.weight;
    if (assessment?.state === "addressed") numerator += dimension.weight;
    if (assessment?.state === "partial") numerator += dimension.weight * 0.5;
  }
  return denominator === 0 ? undefined : (numerator / denominator) * 100;
}
