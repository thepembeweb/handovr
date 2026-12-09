import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { ZodError } from "zod";
import {
  invalidGenerationSource,
  qualifyGenerationSource,
} from "./generation-qualification.js";
import {
  artifactSchema,
  durableJobSchema,
  jobClaimInputSchema,
  jobCompletionInputSchema,
  type Artifact,
  type JobClaimInput,
  type JobCompletionInput,
  type OperationFailure,
} from "@handovr/contracts";
import {
  validateArtifactAdmission,
  EvidencePolicyError,
  type JobRepository,
  type OperationResult,
} from "@handovr/discovery";
import { discoveryCompletionAssessmentSchema } from "@handovr/discovery/runtime";
import { transaction, type VoiceTransaction } from "../voice/postgres.js";
import { canonicalInterview, type InterviewRow } from "../voice/store.js";
import {
  databaseBudget,
  readKnowledge,
  readProject,
  readSmeTurns,
  scopeValues,
  type Scope,
} from "./records.js";

const maxAttempts = 3;
const backoffMs = 1000;
const failure = (code: OperationFailure) => ({ ok: false as const, code });
const success = <T>(value: T) => ({ ok: true as const, value });
type Job = ReturnType<typeof durableJobSchema.parse>;

type JobRow = {
  id: string;
  interview_id: string;
  idempotency_key: string;
  status: Job["status"];
  attempt: number;
  available_at: Date;
  source_revision: number;
  source_review_revision: number;
  source_sequence: number;
  replaces_job_id: string | null;
  lease_owner: string | null;
  lease_token: string | null;
  lease_until: Date | null;
  completion_key: string | null;
  completion_hash: string | null;
  created_at: Date;
  updated_at: Date;
  now: Date;
};

type InterviewSource = {
  row: InterviewRow & {
    review_revision: number;
    closed_at: Date;
    closed_at_text: string;
  };
  interview: ReturnType<typeof canonicalInterview>;
};

function canonicalJob(row: JobRow): Job {
  return durableJobSchema.parse({
    id: row.id,
    type: "generate_artifacts",
    subjectId: row.interview_id,
    status: row.status,
    idempotencyKey: row.idempotency_key,
    attemptCount: row.attempt,
    maxAttempts,
    retryPolicy: { maxAttempts, backoffMs },
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    ...(row.status === "leased" && {
      leaseOwner: row.lease_owner,
      leaseToken: row.lease_token,
      leaseExpiresAt: row.lease_until?.toISOString(),
    }),
  });
}

async function lockInterview(
  client: VoiceTransaction,
  scope: Scope,
): Promise<InterviewSource | undefined> {
  const {
    rows: [row],
  } = await client.query<InterviewSource["row"]>(
    `SELECT i.*, c.closed_at, c.closed_at::text AS closed_at_text FROM handovr_m1.interviews i JOIN handovr_m1.calls c ON c.sid = i.call_sid
      WHERE i.project_id = $1 AND i.id = $2 FOR UPDATE OF i`,
    scopeValues(scope),
  );
  if (!row) return;
  return { row, interview: canonicalInterview(row) };
}

function eligible(state: InterviewSource, job: JobRow) {
  return (
    state.row.discovery_enabled &&
    state.row.live_until &&
    state.row.closed_at &&
    !state.row.withdrawn_at &&
    state.interview.consentStatus === "granted" &&
    state.interview.consentRecord?.scopeAccepted &&
    ["completed", "interrupted", "failed"].includes(state.interview.status) &&
    state.row.review_revision === job.source_review_revision
  );
}

function ownsLease(job: JobRow, token: string) {
  return (
    job.status === "leased" &&
    job.lease_token === token &&
    job.lease_until &&
    job.lease_until.getTime() > job.now.getTime()
  );
}

async function generationInput(
  client: VoiceTransaction,
  scope: Scope,
  state: InterviewSource,
  job: JobRow,
) {
  const project = await readProject(client, scope.projectId);
  const { interview } = state;
  const start = interview.startedAt;
  const consentAt = interview.consentRecord?.consentedAt;
  const {
    live_until: liveUntil,
    closed_at: closedAt,
    session_sid: sessionId,
  } = state.row;
  if (!project || !start || !consentAt || !liveUntil || !closedAt || !sessionId)
    throw invalidGenerationSource;
  const turns = await readSmeTurns(client, scope, {
    sessionId,
    from: new Date(Math.max(Date.parse(consentAt), Date.parse(start))),
    until: liveUntil <= closedAt ? liveUntil : state.row.closed_at_text,
    through: 2147483647,
  });
  const knowledge = await readKnowledge(client, scope);
  const {
    rows: [completion],
  } = await client.query<{
    assessment: unknown;
    discovery_reason: string | null;
    source_revision: number;
    assessed_at: Date | null;
    termination_event: string | null;
  }>(
    `SELECT assessment, discovery_reason, source_revision, assessed_at, termination_event FROM handovr_m1.discovery_completion
    WHERE project_id = $1 AND interview_id = $2`,
    scopeValues(scope),
  );
  if (
    turns.at(-1)?.sequence !== job.source_sequence ||
    !completion ||
    completion.source_revision !== job.source_revision ||
    (knowledge.discovery?.revision ?? 0) !== job.source_revision
  )
    throw invalidGenerationSource;
  const qualified = qualifyGenerationSource(scope, knowledge, turns);
  const historicalCompletion = completion.assessment
    ? discoveryCompletionAssessmentSchema.parse(completion.assessment)
    : undefined;
  if (
    historicalCompletion &&
    ((knowledge.discovery
      ? historicalCompletion.coverageScore !== knowledge.discovery.coverageScore
      : historicalCompletion.coverageScore !== undefined &&
        historicalCompletion.coverageScore !== 0) ||
      historicalCompletion.unresolvedCriticalGapIds.some(
        (id) => !knowledge.gaps.some((gap) => gap.id === id),
      ) ||
      historicalCompletion.unresolvedContradictionIds.some(
        (id) => !knowledge.contradictions.some((item) => item.id === id),
      ))
  )
    throw invalidGenerationSource;
  const historicalCoverage = knowledge.discovery
    ? knowledge.discovery.coverageScore
    : historicalCompletion?.coverageScore;
  return {
    project,
    interview,
    turns,
    ...qualified,
    historicalDiscovery: knowledge.discovery,
    historicalCoverage,
    historicalCompletion,
    // Compatibility aliases carry the same historical values.
    discovery: knowledge.discovery,
    coverage: historicalCoverage,
    completion: historicalCompletion,
    discoveryReason: completion.discovery_reason,
    assessedAt: completion.assessed_at?.toISOString(),
    terminationEvent: completion.termination_event,
    terminationReason: interview.terminationReason,
    sourceRevision: job.source_revision,
    sourceReviewRevision: job.source_review_revision,
    sourceSequence: job.source_sequence,
    replacesJobId: job.replaces_job_id,
    job: canonicalJob(job),
  };
}

export type GenerationInput = Awaited<ReturnType<typeof generationInput>>;

export class PostgresGenerationJobs implements JobRepository {
  constructor(
    private readonly pool: Pool,
    private readonly scope: Scope,
  ) {}

  private async run<T>(
    id: string,
    work: (
      client: VoiceTransaction,
      row: JobRow,
      state: InterviewSource,
    ) => Promise<OperationResult<T>>,
  ): Promise<OperationResult<T>> {
    return transaction(
      this.pool,
      async (client) => {
        const state = await lockInterview(client, this.scope);
        if (!state) return failure("not_found");
        const {
          rows: [row],
        } = await client.query<JobRow>(
          `SELECT *, clock_timestamp() AS now FROM handovr_m1.generation_jobs
          WHERE project_id = $1 AND interview_id = $2 AND id = $3 FOR UPDATE`,
          [...scopeValues(this.scope), id],
        );
        if (!row) return failure("not_found");
        if (!eligible(state, row)) return failure("lease_lost");
        return work(client, row, state);
      },
      databaseBudget(),
    ).catch((error: unknown) =>
      failure(
        error === leaseExpiredDuringCompletion
          ? "lease_lost"
          : error === invalidGenerationSource ||
              error instanceof EvidencePolicyError ||
              error instanceof ZodError
            ? "invalid_source"
            : "persistence_failure",
      ),
    );
  }

  async listRegenerationRequirements() {
    return transaction(
      this.pool,
      async (client) => {
        const { rows } = await client.query<{
          discovery_revision: number;
          review_revision: number;
          source_sequence: number;
          previous_job_id: string;
          status: "awaiting_authorization" | "superseded" | "withdrawn";
        }>(
          `SELECT discovery_revision, review_revision, source_sequence, previous_job_id, status
          FROM handovr_m1.generation_requirements WHERE project_id = $1 AND interview_id = $2
          ORDER BY review_revision DESC LIMIT 100`,
          scopeValues(this.scope),
        );
        return rows;
      },
      databaseBudget(),
    );
  }

  async claim(raw: JobClaimInput): Promise<OperationResult<Job>> {
    const parsed = jobClaimInputSchema.safeParse(raw);
    if (!parsed.success || parsed.data.type !== "generate_artifacts")
      return failure("invalid_state");
    const input = parsed.data;
    return this.run(input.jobId, async (client, row) => {
      if (row.status !== "pending" && row.status !== "leased")
        return failure("invalid_state");
      if (
        row.available_at > row.now ||
        (row.status === "leased" &&
          row.lease_until &&
          row.lease_until > row.now)
      )
        return failure("lease_lost");
      const leaseUntil = new Date(input.leaseExpiresAt);
      if (
        leaseUntil <= row.now ||
        leaseUntil.getTime() > row.now.getTime() + 300000 ||
        row.lease_token === input.leaseToken
      )
        return failure("lease_lost");
      const scope = [...scopeValues(this.scope), row.id];
      if (row.attempt >= maxAttempts) {
        await client.query(
          `UPDATE handovr_m1.generation_jobs SET status = 'failed', failure = 'lease_expired', lease_owner = NULL,
            lease_token = NULL, lease_until = NULL, completed_at = clock_timestamp(), updated_at = clock_timestamp()
            WHERE project_id = $1 AND interview_id = $2 AND id = $3`,
          scope,
        );
        return failure("invalid_state");
      }
      const {
        rows: [claimed],
      } = await client.query<JobRow>(
        `UPDATE handovr_m1.generation_jobs SET status = 'leased', attempt = attempt + 1, lease_owner = $4,
          lease_token = $5, lease_until = $6, updated_at = clock_timestamp()
          WHERE project_id = $1 AND interview_id = $2 AND id = $3 AND $6::timestamptz > clock_timestamp() RETURNING *`,
        [...scope, input.leaseOwner, input.leaseToken, leaseUntil],
      );
      if (!claimed) return failure("lease_lost");
      const attempt = await client.query(
        `INSERT INTO handovr_m1.generation_job_attempts (project_id, interview_id, job_id, attempt, lease_token)
          VALUES ($1,$2,$3,$4,$5) ON CONFLICT (lease_token) DO NOTHING`,
        [...scope, claimed.attempt, input.leaseToken],
      );
      if (!attempt.rowCount) throw leaseExpiredDuringCompletion;
      return success(canonicalJob(claimed));
    });
  }

  async loadInput(
    jobId: string,
    token: string,
  ): Promise<OperationResult<GenerationInput>> {
    return this.run(jobId, async (client, job, state) => {
      if (!ownsLease(job, token)) return failure("lease_lost");
      const source = await generationInput(client, this.scope, state, job);
      const live = await client.query(
        `SELECT 1 FROM handovr_m1.generation_jobs WHERE project_id = $1 AND interview_id = $2 AND id = $3
          AND status = 'leased' AND lease_token = $4 AND lease_until > clock_timestamp()`,
        [...scopeValues(this.scope), job.id, token],
      );
      return live.rowCount ? success(source) : failure("lease_lost");
    });
  }

  async complete(
    raw: JobCompletionInput,
    artifacts: readonly Artifact[] = [],
  ): Promise<OperationResult<Job>> {
    const parsed = jobCompletionInputSchema.safeParse(raw);
    const content = artifactSchema.array().min(1).max(6).safeParse(artifacts);
    if (!parsed.success || !content.success) return failure("invalid_state");
    const input = parsed.data;
    const records = content.data.sort((left, right) =>
      left.type.localeCompare(right.type),
    );
    if (
      new Set(records.map((artifact) => artifact.type)).size !== records.length
    )
      return failure("duplicate");
    const digest = createHash("sha256")
      .update(JSON.stringify(records))
      .digest("hex");
    return this.run(input.jobId, async (client, job, state) => {
      if (job.status === "succeeded") {
        if (job.lease_token !== input.leaseToken) return failure("lease_lost");
        return job.completion_key === input.idempotencyKey &&
          job.completion_hash === digest
          ? success(canonicalJob(job))
          : failure("duplicate");
      }
      if (!ownsLease(job, input.leaseToken)) return failure("lease_lost");
      const source = await generationInput(client, this.scope, state, job);
      for (const artifact of records) {
        if (
          artifact.projectId !== this.scope.projectId ||
          artifact.interviewId !== this.scope.interviewId
        )
          return failure("scope_mismatch");
        try {
          validateArtifactAdmission(artifact, source.claims, source);
        } catch {
          return failure("invalid_state");
        }
      }

      for (const artifact of records) {
        await client.query(
          `INSERT INTO handovr_m1.artifacts (project_id, interview_id, id, job_id, kind, version, status, payload)
            VALUES ($1,$2,$3,$4,$5,$6,'draft',$7)`,
          [
            ...scopeValues(this.scope),
            artifact.id,
            job.id,
            artifact.type,
            artifact.version,
            artifact,
          ],
        );
        await client.query(
          `INSERT INTO handovr_m1.artifact_claims (project_id, interview_id, artifact_id, claim_id, claim_revision)
            SELECT $1,$2,$3,reference."claimId",reference."claimRevision"
              FROM jsonb_to_recordset($4::jsonb) AS reference("claimId" text, "claimRevision" integer)`,
          [
            ...scopeValues(this.scope),
            artifact.id,
            JSON.stringify(artifact.claimDependencies),
          ],
        );
      }
      const {
        rows: [completed],
      } = await client.query<JobRow>(
        `UPDATE handovr_m1.generation_jobs SET status = 'succeeded', lease_owner = NULL, lease_until = NULL,
            completion_key = $5, completion_hash = $6, failure = NULL, completed_at = clock_timestamp(), updated_at = clock_timestamp()
          WHERE project_id = $1 AND interview_id = $2 AND id = $3 AND lease_token = $4 AND lease_until > clock_timestamp()
          RETURNING *`,
        [
          ...scopeValues(this.scope),
          job.id,
          input.leaseToken,
          input.idempotencyKey,
          digest,
        ],
      );
      if (!completed) throw leaseExpiredDuringCompletion;
      return success(canonicalJob(completed));
    });
  }

  async fail(
    raw: JobCompletionInput,
    classification: "retryable" | "permanent" = "retryable",
  ): Promise<OperationResult<Job>> {
    const parsed = jobCompletionInputSchema.safeParse(raw);
    if (!parsed.success || !["retryable", "permanent"].includes(classification))
      return failure("invalid_state");
    const input = parsed.data;
    return this.run(input.jobId, async (client, job) => {
      if (!ownsLease(job, input.leaseToken)) return failure("lease_lost");
      const retry = classification === "retryable" && job.attempt < maxAttempts;
      const {
        rows: [updated],
      } = await client.query<JobRow>(
        `UPDATE handovr_m1.generation_jobs SET status = $5, failure = $6,
          available_at = clock_timestamp() + ($7 * interval '1 millisecond'),
          lease_owner = NULL, lease_token = NULL, lease_until = NULL, updated_at = clock_timestamp(),
          completed_at = CASE WHEN $5 = 'failed' THEN clock_timestamp() END
          WHERE project_id = $1 AND interview_id = $2 AND id = $3 AND lease_token = $4 AND lease_until > clock_timestamp()
          RETURNING *`,
        [
          ...scopeValues(this.scope),
          job.id,
          input.leaseToken,
          retry ? "pending" : "failed",
          classification,
          retry ? backoffMs * 2 ** (job.attempt - 1) : 0,
        ],
      );
      return updated ? success(canonicalJob(updated)) : failure("lease_lost");
    });
  }
}

const leaseExpiredDuringCompletion = Symbol(
  "invalid lease during job mutation",
);
