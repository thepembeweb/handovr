import { createHash } from "node:crypto";
import {
  artifactSynthesisSchema,
  type Artifact,
  type ArtifactSynthesis,
} from "@handovr/contracts";
import { prepareArtifactBatch } from "./artifact-preparation.js";
import type { GenerationInput } from "./generation-jobs.js";

declare const validatedBatchBrand: unique symbol;
export type PreparedArtifactBatch = Readonly<{ [validatedBatchBrand]: true }>;

type IssuedBatch = Readonly<{
  jobId: string;
  leaseToken: string;
  digest: string;
  artifactCount: number;
  dependencyCount: number;
}>;
type Preparation = IssuedBatch & {
  proposal: ArtifactSynthesis;
  generatedAt: string;
  model: string | undefined;
};

const issued = new WeakMap<PreparedArtifactBatch, Preparation>();

export function canonicalArtifactDigest(artifacts: readonly Artifact[]) {
  return createHash("sha256")
    .update(
      JSON.stringify(
        [...artifacts].sort((left, right) =>
          left.type.localeCompare(right.type),
        ),
      ),
    )
    .digest("hex");
}

export function issueArtifactBatch(
  source: GenerationInput,
  raw: unknown,
  generatedAt: string,
  model?: string,
) {
  const leaseToken = source.job.leaseToken;
  if (!leaseToken || source.job.status !== "leased")
    return { ok: false, code: "invalid_source" } as const;
  const proposal = artifactSynthesisSchema.safeParse(raw);
  if (!proposal.success) return { ok: false, code: "invalid_output" } as const;

  const prepared = prepareArtifactBatch(
    source,
    proposal.data,
    generatedAt,
    model,
  );
  if (!prepared.ok) return prepared;
  const value = Object.freeze({}) as PreparedArtifactBatch;
  issued.set(value, {
    proposal: proposal.data,
    generatedAt,
    model,
    jobId: source.job.id,
    leaseToken,
    digest: canonicalArtifactDigest(prepared.value),
    artifactCount: prepared.value.length,
    dependencyCount: prepared.value.reduce(
      (count, artifact) => count + artifact.claimDependencies.length,
      0,
    ),
  });
  return { ok: true, value } as const;
}

export function issuedArtifactBatch(value: unknown): IssuedBatch | undefined {
  const receipt = issued.get(value as PreparedArtifactBatch);
  if (!receipt) return;
  const { jobId, leaseToken, digest, artifactCount, dependencyCount } = receipt;
  return { jobId, leaseToken, digest, artifactCount, dependencyCount };
}

export function revalidateArtifactBatch(
  source: GenerationInput,
  batch: PreparedArtifactBatch,
) {
  const receipt = issued.get(batch);
  if (
    !receipt ||
    source.job.id !== receipt.jobId ||
    source.job.leaseToken !== receipt.leaseToken
  )
    return;
  const canonical = prepareArtifactBatch(
    source,
    receipt.proposal,
    receipt.generatedAt,
    receipt.model,
  );
  if (
    canonical.ok &&
    canonicalArtifactDigest(canonical.value) === receipt.digest
  )
    return canonical.value;
}
