import {
  artifactSchema,
  jobCompletionInputSchema,
  type Artifact,
  type JobClaimInput,
  type JobCompletionInput,
} from "@handovr/contracts";
import {
  validateArtifactAdmission,
  type OperationResult,
} from "@handovr/discovery";
import type { Pool } from "pg";
import { canonicalArtifactDigest } from "../src/discovery/artifact-batch-authority.js";
import { PostgresGenerationJobs } from "../src/discovery/generation-jobs.js";
import {
  databaseBudget,
  scopeValues,
  type Scope,
} from "../src/discovery/records.js";
import { transaction, VoiceCommitUnconfirmed } from "../src/voice/postgres.js";

const expired = Symbol("historical fixture lease expired");

// Historical M3 review and retention tests seed reduced batches only in disposable PostgreSQL.
export class HistoricalM3GenerationFixtures extends PostgresGenerationJobs {
  constructor(
    private readonly pool: Pool,
    private readonly scope: Scope,
  ) {
    super(pool, scope);
  }

  override async claim(input: JobClaimInput) {
    const result = await super.claim(input);
    if (result.ok) {
      const marked = await this.pool.query(
        `UPDATE handovr_m1.generation_job_attempts SET artifact_worker=false
        WHERE project_id=$1 AND interview_id=$2 AND job_id=$3 AND lease_token=$4
          AND invocation_entered_at IS NULL`,
        [...scopeValues(this.scope), input.jobId, input.leaseToken],
      );
      if (marked.rowCount !== 1)
        throw new Error("Missing historical fixture attempt");
    }
    return result;
  }

  async publishFixture(
    raw: JobCompletionInput,
    inputArtifacts: readonly Artifact[],
  ) {
    const input = jobCompletionInputSchema.safeParse(raw);
    const batch = artifactSchema
      .array()
      .min(1)
      .max(6)
      .safeParse(inputArtifacts);
    if (
      !input.success ||
      !batch.success ||
      batch.data.some((artifact) => artifact.generation.source !== undefined)
    )
      return { ok: false, code: "invalid_state" } as const;
    const artifacts = batch.data;
    if (new Set(artifacts.map(({ type }) => type)).size !== artifacts.length)
      return { ok: false, code: "duplicate" } as const;
    const { jobId, leaseToken, idempotencyKey } = input.data;
    const digest = canonicalArtifactDigest(artifacts);
    const source = await this.loadInput(jobId, leaseToken);
    const scope = scopeValues(this.scope);

    return transaction<OperationResult<{ status: "succeeded" }>>(
      this.pool,
      async (client) => {
        const interview = await client.query(
          "SELECT id FROM handovr_m1.interviews WHERE project_id=$1 AND id=$2 FOR UPDATE",
          scope,
        );
        if (!interview.rowCount) return { ok: false, code: "not_found" };
        const {
          rows: [job],
        } = await client.query<{
          status: string;
          lease_token: string;
          completion_key: string | null;
          completion_hash: string | null;
          source_current: boolean;
          artifact_worker: boolean | null;
        }>(
          `SELECT j.status, j.lease_token, j.completion_key, j.completion_hash,
            EXISTS (SELECT 1 FROM handovr_m1.generation_sources s
              WHERE s.project_id=j.project_id AND s.interview_id=j.interview_id
                AND s.source_revision=j.source_revision AND s.source_review_revision=j.source_review_revision
                AND s.source_sequence=j.source_sequence) AS source_current, a.artifact_worker
          FROM handovr_m1.generation_jobs j LEFT JOIN handovr_m1.generation_job_attempts a
            ON a.project_id=j.project_id AND a.interview_id=j.interview_id AND a.job_id=j.id AND a.lease_token=j.lease_token
          WHERE j.project_id=$1 AND j.interview_id=$2 AND j.id=$3 FOR UPDATE OF j`,
          [...scope, jobId],
        );
        if (!job) return { ok: false, code: "not_found" };
        if (!job.source_current || job.lease_token !== leaseToken)
          return { ok: false, code: "lease_lost" };
        if (job.artifact_worker !== false)
          return { ok: false, code: "invalid_state" };
        if (job.status === "succeeded") {
          return job.completion_key === idempotencyKey &&
            job.completion_hash === digest
            ? { ok: true, value: { status: "succeeded" } }
            : { ok: false, code: "duplicate" };
        }
        if (!source.ok) return source;
        for (const artifact of artifacts) {
          if (
            artifact.projectId !== this.scope.projectId ||
            artifact.interviewId !== this.scope.interviewId
          )
            return { ok: false, code: "scope_mismatch" };
          try {
            validateArtifactAdmission(
              artifact,
              source.value.claims,
              source.value,
            );
          } catch {
            return { ok: false, code: "invalid_state" };
          }
        }
        const completed = await client.query(
          `UPDATE handovr_m1.generation_jobs SET status='succeeded', lease_owner=NULL, lease_until=NULL,
            completion_key=$5, completion_hash=$6, failure=NULL, completed_at=clock_timestamp(), updated_at=clock_timestamp()
          WHERE project_id=$1 AND interview_id=$2 AND id=$3 AND lease_token=$4 AND status='leased'
            AND lease_until > clock_timestamp()`,
          [...scope, jobId, leaseToken, idempotencyKey, digest],
        );
        if (completed.rowCount !== 1) throw expired;
        for (const artifact of artifacts) {
          await client.query(
            `INSERT INTO handovr_m1.artifacts (project_id, interview_id, id, job_id, kind, version, status, payload)
            VALUES ($1,$2,$3,$4,$5,$6,'draft',$7)`,
            [
              ...scope,
              artifact.id,
              jobId,
              artifact.type,
              artifact.version,
              artifact,
            ],
          );
          for (const { claimId, claimRevision } of artifact.claimDependencies)
            await client.query(
              `INSERT INTO handovr_m1.artifact_claims (project_id, interview_id, artifact_id, claim_id, claim_revision)
              VALUES ($1,$2,$3,$4,$5)`,
              [...scope, artifact.id, claimId, claimRevision],
            );
        }
        return { ok: true, value: { status: "succeeded" } };
      },
      databaseBudget(),
    ).catch(
      (error: unknown) =>
        ({
          ok: false,
          code:
            error === expired
              ? "lease_lost"
              : error instanceof VoiceCommitUnconfirmed
                ? "commit_unconfirmed"
                : "persistence_failure",
        }) as const,
    );
  }
}
