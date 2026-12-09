import type { ConversationTurn, KnowledgeClaim } from "@handovr/contracts";
import {
  EvidencePolicyError,
  validateClaimEvidence,
  validateSourceTurns,
} from "@handovr/discovery";
import type { Scope, readKnowledge } from "./records.js";

export const invalidGenerationSource = Symbol("invalid generation source");

type DependencyStatus =
  | "eligible"
  | "rejected"
  | "superseded"
  | "clarification_required"
  | "ineligible_evidence";

function eligibility(
  claim: KnowledgeClaim,
  superseded: ReadonlySet<string | undefined>,
  turns: ConversationTurn[],
): DependencyStatus {
  if (superseded.has(claim.id)) return "superseded";
  if (claim.reviewStatus === "rejected") return "rejected";
  if (claim.reviewStatus === "clarification_requested")
    return "clarification_required";
  try {
    validateClaimEvidence(claim, turns, claim.revision);
    return "eligible";
  } catch (error) {
    if (error instanceof EvidencePolicyError) return "ineligible_evidence";
    throw error;
  }
}

export function qualifyGenerationSource(
  scope: Scope,
  knowledge: Awaited<ReturnType<typeof readKnowledge>>,
  turns: ConversationTurn[],
) {
  if (
    [
      ...knowledge.claims,
      ...knowledge.gaps,
      ...knowledge.contradictions,
      ...(knowledge.discovery ? [knowledge.discovery] : []),
    ].some(
      (item) =>
        item.projectId !== scope.projectId ||
        item.interviewId !== scope.interviewId,
    )
  )
    throw invalidGenerationSource;

  const knownClaims = new Set(knowledge.claims.map(({ id }) => id));
  const replaced = new Set(
    knowledge.claims.flatMap((claim) =>
      claim.supersedesClaimId ? [claim.supersedesClaimId] : [],
    ),
  );
  if ([...replaced].some((id) => !knownClaims.has(id)))
    throw invalidGenerationSource;
  const dependencies = new Map(
    knowledge.claims.map(
      (claim) =>
        [
          claim.id,
          {
            claimId: claim.id,
            revision: claim.revision,
            reviewStatus: claim.reviewStatus,
            eligibility: eligibility(claim, replaced, turns),
          },
        ] as const,
    ),
  );
  const dependency = (id: string) => {
    const found = dependencies.get(id);
    if (!found) throw invalidGenerationSource;
    return found;
  };

  // Historical assessments cite SME turns directly, independently of claim review.
  for (const assessment of knowledge.discovery?.assessments ?? []) {
    if (assessment.evidenceTurnIds.length)
      validateSourceTurns(scope, assessment.evidenceTurnIds, turns);
  }
  const claims = knowledge.claims
    .filter(({ id }) => dependency(id).eligibility === "eligible")
    .map((claim) => ({ ...claim, superseded: false }));
  const historicalDependencies = knowledge.claims.flatMap((claim) => {
    const reference = dependency(claim.id);
    return reference.eligibility === "eligible"
      ? []
      : [
          {
            ...reference,
            historicalStatement: claim.statement,
            use: "historical_only" as const,
          },
        ];
  });
  const gaps = knowledge.gaps.map((gap) => {
    const relatedDependencies = gap.relatedClaimIds.map(dependency);
    const resolutionDependencies = gap.resolvingClaimIds.map(dependency);
    const generationDisposition =
      gap.status === "open"
        ? "actionable"
        : gap.status !== "resolved"
          ? "historical"
          : resolutionDependencies.length &&
              resolutionDependencies.every(
                (item) => item.eligibility === "eligible",
              )
            ? "supported_resolution"
            : "reassess_resolution";
    return {
      ...gap,
      relatedDependencies,
      resolutionDependencies,
      generationDisposition,
    };
  });
  const contradictions = knowledge.contradictions.map((item) => {
    const competingDependencies = item.claimIds.map(dependency);
    const generationDisposition = competingDependencies.some(
      ({ eligibility }) => eligibility !== "eligible",
    )
      ? "historical_support_changed"
      : item.resolutionStatus === "open"
        ? "unresolved"
        : "historical";
    return { ...item, competingDependencies, generationDisposition };
  });
  const generationLimitations = [
    ...(claims.length === 0 ? ["no_eligible_claims" as const] : []),
    ...(claims.some((claim) => claim.reviewStatus !== "approved")
      ? ["unapproved_claims" as const]
      : []),
    ...(historicalDependencies.length ? ["ineligible_knowledge" as const] : []),
    ...(gaps.some(
      (gap) =>
        gap.generationDisposition === "actionable" ||
        gap.generationDisposition === "reassess_resolution",
    )
      ? ["actionable_gaps" as const]
      : []),
    ...(contradictions.some((item) => item.resolutionStatus === "open")
      ? ["unresolved_disagreements" as const]
      : []),
  ];
  return {
    claims,
    historicalDependencies,
    gaps,
    contradictions,
    generationLimitations,
  };
}
