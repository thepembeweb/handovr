export class EvidencePolicyError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface TurnRef {
  id: string;
  projectId: string;
  interviewId: string;
  finalTranscript: boolean;
}
export interface ClaimRef {
  id: string;
  projectId: string;
  interviewId: string;
  sourceTurnIds: string[];
  revision: number;
}
export interface ArtifactClaimRef {
  artifactId: string;
  claimIds: string[];
}

export function validateClaimEvidence(
  claim: ClaimRef,
  turns: TurnRef[],
  completedClaimRevision: number,
): void {
  if (claim.revision !== completedClaimRevision) {
    throw new EvidencePolicyError(
      "CLAIM_REVISION_CONFLICT",
      "Claim revision does not match the expected revision",
    );
  }
  if (claim.sourceTurnIds.length === 0) {
    throw new EvidencePolicyError(
      "MISSING_SOURCE_TURNS",
      "An asserted claim must cite source turns",
    );
  }
  if (new Set(claim.sourceTurnIds).size !== claim.sourceTurnIds.length) {
    throw new EvidencePolicyError(
      "DUPLICATE_EVIDENCE",
      "Duplicate evidence references are not allowed",
    );
  }
  for (const turnId of claim.sourceTurnIds) {
    const turn = turns.find((candidate) => candidate.id === turnId);
    if (!turn)
      throw new EvidencePolicyError(
        "MISSING_SOURCE_TURN",
        `Source turn not found: ${turnId}`,
      );
    if (!turn.finalTranscript)
      throw new EvidencePolicyError(
        "INCOMPLETE_SOURCE_TURN",
        `Source turn is not a completed transcript: ${turnId}`,
      );
    if (
      turn.projectId !== claim.projectId ||
      turn.interviewId !== claim.interviewId
    ) {
      throw new EvidencePolicyError(
        "SOURCE_SCOPE_MISMATCH",
        `Source turn is outside the claim scope: ${turnId}`,
      );
    }
  }
}

export function validateArtifactClaimReferences(
  artifact: ArtifactClaimRef,
  claims: ClaimRef[],
): void {
  if (new Set(artifact.claimIds).size !== artifact.claimIds.length) {
    throw new EvidencePolicyError(
      "DUPLICATE_ARTIFACT_CLAIM",
      "Duplicate artifact claim references are not allowed",
    );
  }
  for (const claimId of artifact.claimIds) {
    if (!claims.some((claim) => claim.id === claimId)) {
      throw new EvidencePolicyError(
        "INVALID_CLAIM_REFERENCE",
        `Artifact references unknown claim: ${claimId}`,
      );
    }
  }
}

export function shouldMarkArtifactStale(
  claimRevisionBefore: number,
  claimRevisionAfter: number,
  artifactVersion: number,
): boolean {
  return (
    claimRevisionAfter !== claimRevisionBefore ||
    claimRevisionAfter > artifactVersion
  );
}
