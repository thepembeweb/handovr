import {
  artifactSchema,
  conversationTurnSchema,
  knowledgeClaimSchema,
  revisionSchema,
  type Artifact,
  type ArtifactClaimDependency,
  type ConversationTurn,
  type KnowledgeClaim,
  type KnowledgeGap,
  type PotentialContradiction,
} from "@handovr/contracts";
import { z, ZodError } from "zod";

export class EvidencePolicyError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export type TurnRef = Pick<
  ConversationTurn,
  | "id"
  | "projectId"
  | "interviewId"
  | "finalTranscript"
  | "role"
  | "deliveryStatus"
  | "interrupted"
  | "interruptedAt"
>;
export interface ClaimRef {
  id: string;
  projectId: string;
  interviewId: string;
  sourceTurnIds: string[];
  revision: number;
}
export type ArtifactSourceClaim = KnowledgeClaim & { superseded: boolean };
const artifactSourceClaimSchema = knowledgeClaimSchema.extend({
  superseded: z.boolean(),
});
export interface ArtifactReferenceContext {
  turns: readonly TurnRef[];
  gaps: readonly KnowledgeGap[];
  contradictions: readonly PotentialContradiction[];
}

export function validateClaimEvidence(
  claim: ClaimRef,
  turns: TurnRef[],
  completedClaimRevision: number,
): void {
  if (
    !revisionSchema.safeParse(claim.revision).success ||
    !revisionSchema.safeParse(completedClaimRevision).success ||
    claim.revision !== completedClaimRevision
  ) {
    throw new EvidencePolicyError(
      "CLAIM_REVISION_CONFLICT",
      "Claim revision does not match the expected revision",
    );
  }
  validateSourceTurns(claim, claim.sourceTurnIds, turns);
}

export function validateSourceTurns(
  scope: { projectId: string; interviewId: string },
  sourceTurnIds: readonly string[],
  turns: readonly TurnRef[],
): void {
  if (sourceTurnIds.length === 0) {
    throw new EvidencePolicyError(
      "MISSING_SOURCE_TURNS",
      "An asserted claim must cite source turns",
    );
  }
  if (new Set(sourceTurnIds).size !== sourceTurnIds.length) {
    throw new EvidencePolicyError(
      "DUPLICATE_EVIDENCE",
      "Duplicate evidence references are not allowed",
    );
  }
  for (const turnId of sourceTurnIds) {
    const matches = turns.filter((candidate) => candidate.id === turnId);
    if (matches.length > 1)
      throw new EvidencePolicyError(
        "AMBIGUOUS_SOURCE_TURN",
        `Ambiguous source turn: ${turnId}`,
      );
    const rawTurn = matches[0];
    const turn =
      rawTurn &&
      conversationTurnSchema
        .pick({
          id: true,
          projectId: true,
          interviewId: true,
          finalTranscript: true,
          role: true,
          deliveryStatus: true,
          interrupted: true,
          interruptedAt: true,
        })
        .parse(rawTurn);
    if (!turn)
      throw new EvidencePolicyError(
        "MISSING_SOURCE_TURN",
        `Source turn not found: ${turnId}`,
      );
    if (turn.role !== "user")
      throw new EvidencePolicyError(
        "INELIGIBLE_SOURCE_ROLE",
        `Source turn is not SME input: ${turnId}`,
      );
    if (!turn.finalTranscript)
      throw new EvidencePolicyError(
        "INCOMPLETE_SOURCE_TURN",
        `Source turn is not a completed transcript: ${turnId}`,
      );
    if (
      turn.projectId !== scope.projectId ||
      turn.interviewId !== scope.interviewId
    ) {
      throw new EvidencePolicyError(
        "SOURCE_SCOPE_MISMATCH",
        `Source turn is outside the claim scope: ${turnId}`,
      );
    }
  }
}

export function validateArtifactClaimReferences(
  artifact: Artifact,
  claims: readonly ArtifactSourceClaim[],
  context: ArtifactReferenceContext,
): void {
  artifactSchema.parse(artifact);
  for (const dependency of artifact.claimDependencies) {
    const matches = claims.filter((claim) => claim.id === dependency.claimId);
    if (matches.length !== 1)
      throw new EvidencePolicyError(
        "INVALID_CLAIM_REFERENCE",
        `Missing or ambiguous claim: ${dependency.claimId}`,
      );
    const claim = matches[0];
    if (
      !claim ||
      claim.projectId !== artifact.projectId ||
      claim.interviewId !== artifact.interviewId
    )
      throw new EvidencePolicyError(
        "CLAIM_SCOPE_MISMATCH",
        `Claim outside artifact scope: ${dependency.claimId}`,
      );
    artifactSourceClaimSchema.parse(claim);
    validateClaimEvidence(claim, [...context.turns], claim.revision);
  }
  validateArtifactNonClaimReferences(artifact, context);
}

function validateArtifactNonClaimReferences(
  artifact: Artifact,
  context: ArtifactReferenceContext,
): void {
  if (artifact.type === "interview_summary")
    validateSourceTurns(artifact, artifact.sourceTurnIds, context.turns);
  if (artifact.type === "knowledge_gap_report") {
    for (const [ids, records] of [
      [artifact.gapIds, context.gaps],
      [artifact.contradictionIds, context.contradictions],
    ] as const) {
      if (new Set(ids).size !== ids.length)
        throw new EvidencePolicyError(
          "DUPLICATE_REFERENCE",
          "Duplicate report reference",
        );
      for (const id of ids) {
        const matches = records.filter((record) => record.id === id);
        const record = matches[0];
        if (
          matches.length !== 1 ||
          !record ||
          record.projectId !== artifact.projectId ||
          record.interviewId !== artifact.interviewId
        )
          throw new EvidencePolicyError(
            "INVALID_REPORT_REFERENCE",
            `Invalid report reference: ${id}`,
          );
      }
    }
  }
}

export interface HistoricalArtifactInspection {
  dependencies: {
    claimId: string;
    recordedRevision: number;
    currentRevision?: number;
    status: "current" | "stale" | "unavailable";
  }[];
  stale: boolean;
}

export function inspectHistoricalArtifact(
  artifact: Artifact,
  claims: readonly ArtifactSourceClaim[],
  context: ArtifactReferenceContext,
): HistoricalArtifactInspection {
  artifactSchema.parse(artifact);
  validateArtifactNonClaimReferences(artifact, context);
  const dependencies = artifact.claimDependencies.map((dependency) => {
    const matches = claims.filter((claim) => claim.id === dependency.claimId);
    if (matches.length > 1)
      throw new EvidencePolicyError(
        "INVALID_CLAIM_REFERENCE",
        `Ambiguous claim: ${dependency.claimId}`,
      );
    const claim = matches[0];
    if (!claim)
      return {
        claimId: dependency.claimId,
        recordedRevision: dependency.claimRevision,
        status: "unavailable" as const,
      };
    if (
      claim.projectId !== artifact.projectId ||
      claim.interviewId !== artifact.interviewId
    )
      throw new EvidencePolicyError(
        "CLAIM_SCOPE_MISMATCH",
        `Claim outside artifact scope: ${dependency.claimId}`,
      );
    let status: "current" | "stale" = "current";
    try {
      validateCurrentDependency(artifact, dependency, claims, context.turns);
    } catch (error) {
      if (!(error instanceof EvidencePolicyError || error instanceof ZodError))
        throw error;
      status = "stale";
    }
    return {
      claimId: dependency.claimId,
      recordedRevision: dependency.claimRevision,
      currentRevision: claim.revision,
      status,
    };
  });
  return {
    dependencies,
    stale:
      artifact.staleness.stale ||
      artifact.reviewStatus === "stale" ||
      dependencies.some((item) => item.status !== "current"),
  };
}

function validateCurrentDependency(
  artifact: Artifact,
  dependency: ArtifactClaimDependency,
  claims: readonly ArtifactSourceClaim[],
  turns: readonly TurnRef[],
): void {
  const matches = claims.filter((claim) => claim.id === dependency.claimId);
  const claim = matches[0];
  if (matches.length !== 1 || !claim)
    throw new EvidencePolicyError(
      "INVALID_CLAIM_REFERENCE",
      `Missing or ambiguous claim: ${dependency.claimId}`,
    );
  artifactSourceClaimSchema.parse(claim);
  if (
    claim.projectId !== artifact.projectId ||
    claim.interviewId !== artifact.interviewId
  )
    throw new EvidencePolicyError(
      "CLAIM_SCOPE_MISMATCH",
      `Claim outside artifact scope: ${dependency.claimId}`,
    );
  if (claim.reviewStatus === "rejected" || claim.superseded)
    throw new EvidencePolicyError(
      "INELIGIBLE_CLAIM",
      `Ineligible claim: ${dependency.claimId}`,
    );
  validateClaimEvidence(claim, [...turns], dependency.claimRevision);
}

export function validateArtifactAdmission(
  artifact: Artifact,
  claims: readonly ArtifactSourceClaim[],
  context: ArtifactReferenceContext,
): void {
  validateArtifactClaimReferences(artifact, claims, context);
  if (
    artifact.version < 1 ||
    artifact.reviewStatus !== "draft" ||
    artifact.staleness.stale ||
    artifact.staleness.reason !== undefined ||
    artifact.staleness.detectedAt !== undefined ||
    artifact.generation.generatedAt !== artifact.createdAt ||
    artifact.updatedAt !== artifact.createdAt
  )
    throw new EvidencePolicyError(
      "INVALID_ARTIFACT_INITIAL_STATE",
      "A new artifact must be a current draft with consistent generation metadata",
    );
  for (const dependency of artifact.claimDependencies)
    validateCurrentDependency(artifact, dependency, claims, context.turns);
}

export function shouldMarkArtifactStale(
  artifact: Artifact,
  claims: readonly ArtifactSourceClaim[],
  turns: readonly TurnRef[],
): boolean {
  if (artifact.staleness.stale || artifact.reviewStatus === "stale")
    return true;
  if (!artifactSchema.safeParse(artifact).success) return true;
  return artifact.claimDependencies.some((dependency) => {
    try {
      validateCurrentDependency(artifact, dependency, claims, turns);
      return false;
    } catch (error) {
      if (error instanceof EvidencePolicyError || error instanceof ZodError)
        return true;
      throw error;
    }
  });
}
