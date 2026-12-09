import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { z, ZodError } from "zod";
import {
  invalidGenerationSource,
  qualifyGenerationSource,
} from "./generation-qualification.js";
import {
  domainIdSchema,
  revisionSchema,
  userContextSchema,
  durableJobSchema,
  jobClaimInputSchema,
  jobCompletionInputSchema,
  type Artifact,
  type JobClaimInput,
  type JobCompletionInput,
  type OperationFailure,
} from "@handovr/contracts";
import {
  EvidencePolicyError,
  type JobRepository,
  type OperationResult,
} from "@handovr/discovery";
import { discoveryCompletionAssessmentSchema } from "@handovr/discovery/runtime";
import {
  transaction,
  VoiceCommitUnconfirmed,
  VoiceDatabaseDeadline,
  type VoiceTransaction,
} from "../voice/postgres.js";
import { remainingMs, type VoiceDeadline } from "../voice/deadline.js";
import {
  generationDbBudget,
  minimumProviderWindowMs,
} from "./generation-budget.js";
import { artifactLimits } from "./artifact-context.js";
import { artifactKinds } from "./artifact-preparation.js";
import {
  issuedArtifactBatch,
  revalidateArtifactBatch,
  type PreparedArtifactBatch,
} from "./artifact-batch-authority.js";
import {
  generationTraceSchema,
  type GenerationTrace,
} from "./generation-trace.js";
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

const regenerationInputSchema = z
  .object({
    actor: userContextSchema,
    discoveryRevision: revisionSchema,
    reviewRevision: revisionSchema,
    sourceSequence: z.number().int().positive().safe(),
    previousJobId: domainIdSchema,
  })
  .strict();

async function artifactVersions(client: VoiceTransaction, scope: Scope) {
  const { rows } = await client.query<{
    kind: Artifact["type"];
    version: number;
  }>(
    "SELECT kind, max(version) AS version FROM handovr_m1.artifacts WHERE project_id = $1 AND interview_id = $2 GROUP BY kind",
    scopeValues(scope),
  );
  return Object.fromEntries(
    rows.map(({ kind, version }) => [kind, version]),
  ) as Partial<Record<Artifact["type"], number>>;
}

export async function nextGenerationJob(pool: Pool, deadline?: VoiceDeadline) {
  return transaction(
    pool,
    async (client) => {
      const {
        rows: [row],
      } = await client.query<{
        projectId: string;
        interviewId: string;
        id: string;
      }>(`
      SELECT project_id AS "projectId", interview_id AS "interviewId", id
      FROM (
        (SELECT project_id, interview_id, id, available_at AS ready_at
          FROM handovr_m1.generation_jobs
          WHERE status='pending' AND available_at <= statement_timestamp()
          ORDER BY available_at, id LIMIT 1)
        UNION ALL
        (SELECT project_id, interview_id, id, lease_until AS ready_at
          FROM handovr_m1.generation_jobs
          WHERE status='leased' AND lease_until <= statement_timestamp()
          ORDER BY lease_until, id LIMIT 1)
      ) AS ready
      ORDER BY ready_at, id LIMIT 1`);
      return row;
    },
    generationDbBudget(deadline),
  );
}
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
    artifactVersions: await artifactVersions(client, scope),
  };
}

export type GenerationInput = Awaited<ReturnType<typeof generationInput>>;

export class PostgresGenerationJobs
  implements Pick<JobRepository, "claim" | "fail">
{
  readonly #pool: Pool;
  readonly #scope: Scope;

  constructor(pool: Pool, scope: Scope) {
    this.#pool = pool;
    this.#scope = {
      projectId: scope.projectId,
      interviewId: scope.interviewId,
    };
  }

  async #run<T>(
    id: string,
    work: (
      client: VoiceTransaction,
      row: JobRow,
      state: InterviewSource,
    ) => Promise<OperationResult<T>>,
    deadline?: VoiceDeadline,
    readCommittedHistory = false,
  ): Promise<OperationResult<T>> {
    const operationDeadline = generationDbBudget(deadline);
    const cappedByWorker = deadline?.at === operationDeadline.at;
    const workerLockLimit =
      cappedByWorker && remainingMs(operationDeadline) <= 1500;
    return transaction(
      this.#pool,
      async (client) => {
        const state = await lockInterview(client, this.#scope);
        if (!state) return failure("not_found");
        const {
          rows: [row],
        } = await client.query<JobRow>(
          `SELECT *, clock_timestamp() AS now FROM handovr_m1.generation_jobs
          WHERE project_id = $1 AND interview_id = $2 AND id = $3 FOR UPDATE`,
          [...scopeValues(this.#scope), id],
        );
        if (!row) return failure("not_found");
        const readableHistory =
          readCommittedHistory &&
          row.status === "succeeded" &&
          state.interview.consentStatus === "granted" &&
          !state.row.withdrawn_at;
        if (!readableHistory && !eligible(state, row))
          return failure("lease_lost");
        return work(client, row, state);
      },
      operationDeadline,
    ).catch((error: unknown) => {
      if (error instanceof VoiceCommitUnconfirmed)
        return failure("commit_unconfirmed");
      if (error === leaseExpiredDuringCompletion) return failure("lease_lost");
      const sqlState =
        typeof error === "object" && error !== null && "code" in error
          ? error.code
          : undefined;
      // PostgreSQL may reach the transaction-local timeout just before the JS watchdog.
      const serverBudget =
        cappedByWorker &&
        (sqlState === "25P04" ||
          sqlState === "57014" ||
          (workerLockLimit && sqlState === "55P03"));
      if (
        deadline &&
        (serverBudget ||
          (error instanceof VoiceDatabaseDeadline && cappedByWorker) ||
          remainingMs(deadline) === 0 ||
          deadline.signal?.aborted)
      )
        return failure("budget_exhausted");
      return failure(
        error === invalidGenerationSource ||
          error instanceof EvidencePolicyError ||
          error instanceof ZodError
          ? "invalid_source"
          : "persistence_failure",
      );
    });
  }

  async readExecution(jobId: string) {
    return transaction(
      this.#pool,
      async (client) => {
        const { rows } = await client.query<{
          status: Job["status"];
          failure: string | null;
          source_revision: number;
          source_review_revision: number;
          source_sequence: number;
          attempt: number | null;
          invocation_entered_at: Date | null;
          trace: unknown;
        }>(
          `SELECT j.status,j.failure,j.source_revision,j.source_review_revision,j.source_sequence,
          a.attempt,a.invocation_entered_at,a.trace
        FROM handovr_m1.generation_jobs j JOIN handovr_m1.interviews i
          ON i.project_id=j.project_id AND i.id=j.interview_id
        LEFT JOIN handovr_m1.generation_job_attempts a ON a.project_id=j.project_id
          AND a.interview_id=j.interview_id AND a.job_id=j.id
        WHERE j.project_id=$1 AND j.interview_id=$2 AND j.id=$3
          AND i.withdrawn_at IS NULL AND i.state->>'consentStatus'='granted'
        ORDER BY a.attempt`,
          [...scopeValues(this.#scope), jobId],
        );
        return rows.map(({ trace, ...row }) => ({
          ...row,
          trace: generationTraceSchema.parse(trace ?? {}),
        }));
      },
      databaseBudget(),
    );
  }

  async listRegenerationRequirements() {
    return transaction(
      this.#pool,
      async (client) => {
        const { rows } = await client.query<{
          discovery_revision: number;
          review_revision: number;
          source_sequence: number;
          previous_job_id: string;
          status:
            | "awaiting_authorization"
            | "authorized"
            | "superseded"
            | "withdrawn";
          authorized_job_id: string | null;
          authorized_by: string | null;
          authorized_at: Date | null;
        }>(
          `SELECT discovery_revision, review_revision, source_sequence, previous_job_id, status,
            authorized_job_id, authorized_by, authorized_at
          FROM handovr_m1.generation_requirements WHERE project_id = $1 AND interview_id = $2
          ORDER BY review_revision DESC LIMIT 100`,
          scopeValues(this.#scope),
        );
        return rows;
      },
      databaseBudget(),
    );
  }

  // The actor comes from trusted authentication, just as it does for claim review.
  async authorizeRegeneration(
    raw: z.input<typeof regenerationInputSchema>,
  ): Promise<OperationResult<{ jobId: string }>> {
    const parsed = regenerationInputSchema.safeParse(raw);
    if (
      !parsed.success ||
      parsed.data.actor.role !== "knowledge_manager" ||
      !parsed.data.actor.projectIds.includes(this.#scope.projectId)
    )
      return failure("scope_mismatch");
    const input = parsed.data;
    return transaction<OperationResult<{ jobId: string }>>(
      this.#pool,
      async (client) => {
        const state = await lockInterview(client, this.#scope);
        if (!state) return failure("not_found");
        if (
          state.row.withdrawn_at ||
          state.interview.consentStatus !== "granted"
        )
          return failure("consent_withdrawn");
        if (state.row.review_revision !== input.reviewRevision)
          return failure("revision_conflict");
        const bind = [
          ...scopeValues(this.#scope),
          input.discoveryRevision,
          input.reviewRevision,
        ];
        const {
          rows: [requirement],
        } = await client.query<{
          status: string;
          authorized_job_id: string | null;
          source_sequence: number;
          previous_job_id: string;
          current_sequence: number;
          available_at: Date;
          ready: boolean;
        }>(
          `SELECT r.status, r.authorized_job_id, r.source_sequence, r.previous_job_id,
                s.source_sequence AS current_sequence, s.available_at, s.available_at <= clock_timestamp() AS ready
          FROM handovr_m1.generation_requirements r JOIN handovr_m1.generation_sources s
            ON s.project_id = r.project_id AND s.interview_id = r.interview_id
            AND s.source_revision = r.discovery_revision AND s.source_review_revision = r.review_revision
          JOIN handovr_m1.generation_jobs previous ON previous.project_id = r.project_id
            AND previous.interview_id = r.interview_id AND previous.id = r.previous_job_id
            AND previous.status = 'succeeded'
          WHERE r.project_id=$1 AND r.interview_id=$2 AND r.discovery_revision=$3 AND r.review_revision=$4`,
          bind,
        );
        if (!requirement) return failure("not_found");
        if (
          requirement.source_sequence !== input.sourceSequence ||
          requirement.current_sequence !== input.sourceSequence ||
          requirement.previous_job_id !== input.previousJobId
        )
          return failure("revision_conflict");
        if (
          requirement.status === "authorized" &&
          requirement.authorized_job_id
        )
          return success({ jobId: requirement.authorized_job_id });
        if (
          requirement.status !== "awaiting_authorization" ||
          !requirement.ready
        )
          return failure("invalid_state");
        const { rowCount: active } = await client.query(
          "SELECT 1 FROM handovr_m1.generation_jobs WHERE project_id=$1 AND interview_id=$2 AND status IN ('pending','leased') LIMIT 1",
          scopeValues(this.#scope),
        );
        if (active) return failure("duplicate");

        const jobId = "job:" + randomUUID();
        await client.query(
          `INSERT INTO handovr_m1.generation_jobs
          (project_id, interview_id, source_revision, source_review_revision, id, idempotency_key, source_sequence, replaces_job_id, available_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            ...bind,
            jobId,
            "generation:regeneration:" +
              input.discoveryRevision +
              ":" +
              input.reviewRevision,
            input.sourceSequence,
            input.previousJobId,
            requirement.available_at,
          ],
        );
        await client.query(
          "INSERT INTO handovr_m1.users (id) VALUES ($1) ON CONFLICT DO NOTHING",
          [input.actor.userId],
        );
        await client.query(
          `UPDATE handovr_m1.generation_requirements SET status='authorized', authorized_by=$5,
          authorized_job_id=$6, authorized_at=clock_timestamp()
        WHERE project_id=$1 AND interview_id=$2 AND discovery_revision=$3 AND review_revision=$4`,
          [...bind, input.actor.userId, jobId],
        );
        return success({ jobId });
      },
      databaseBudget(),
    ).catch((error: unknown) =>
      failure(
        error instanceof VoiceCommitUnconfirmed
          ? "commit_unconfirmed"
          : "persistence_failure",
      ),
    );
  }

  async claim(
    raw: JobClaimInput,
    deadline?: VoiceDeadline,
  ): Promise<OperationResult<Job & { leaseRemainingMs: number }>> {
    const parsed = jobClaimInputSchema.safeParse(raw);
    if (!parsed.success || parsed.data.type !== "generate_artifacts")
      return failure("invalid_state");
    const input = parsed.data;
    return this.#run(
      input.jobId,
      async (client, row) => {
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
        const scope = [...scopeValues(this.#scope), row.id];
        if (row.status === "leased") {
          const uncertain = await client.query(
            `UPDATE handovr_m1.generation_job_attempts SET trace = trace || '{"outcome":"invocation_unconfirmed"}'::jsonb
          WHERE project_id=$1 AND interview_id=$2 AND job_id=$3 AND attempt=$4 AND invocation_entered_at IS NOT NULL`,
            [...scope, row.attempt],
          );
          if (uncertain.rowCount) {
            await client.query(
              `UPDATE handovr_m1.generation_jobs SET status='failed', failure='permanent',
              lease_owner=NULL, lease_token=NULL, lease_until=NULL, completed_at=clock_timestamp(), updated_at=clock_timestamp()
            WHERE project_id=$1 AND interview_id=$2 AND id=$3`,
              scope,
            );
            return failure("invalid_state");
          }
        }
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
        } = await client.query<JobRow & { lease_remaining_ms: number }>(
          `UPDATE handovr_m1.generation_jobs SET status = 'leased', attempt = attempt + 1, lease_owner = $4,
          lease_token = $5, lease_until = least($6::timestamptz, clock_timestamp() + ($7::integer * interval '1 millisecond')),
          updated_at = clock_timestamp()
          WHERE project_id = $1 AND interview_id = $2 AND id = $3 AND $6::timestamptz > clock_timestamp()
          RETURNING *, greatest(0, floor(extract(epoch FROM (lease_until - clock_timestamp())) * 1000))::integer AS lease_remaining_ms`,
          [
            ...scope,
            input.leaseOwner,
            input.leaseToken,
            leaseUntil,
            artifactLimits.leaseMs,
          ],
        );
        if (!claimed) return failure("lease_lost");
        const attempt = await client.query(
          `INSERT INTO handovr_m1.generation_job_attempts (project_id, interview_id, job_id, attempt, lease_token, artifact_worker)
          VALUES ($1,$2,$3,$4,$5,true) ON CONFLICT (lease_token) DO NOTHING`,
          [...scope, claimed.attempt, input.leaseToken],
        );
        if (!attempt.rowCount) throw leaseExpiredDuringCompletion;
        return success({
          ...canonicalJob(claimed),
          leaseRemainingMs: claimed.lease_remaining_ms,
        });
      },
      deadline,
    );
  }

  async loadInput(
    jobId: string,
    token: string,
    deadline?: VoiceDeadline,
  ): Promise<OperationResult<GenerationInput>> {
    return this.#run(
      jobId,
      async (client, job, state) => {
        if (!ownsLease(job, token)) return failure("lease_lost");
        const source = await generationInput(client, this.#scope, state, job);
        const live = await client.query(
          `SELECT 1 FROM handovr_m1.generation_jobs WHERE project_id = $1 AND interview_id = $2 AND id = $3
          AND status = 'leased' AND lease_token = $4 AND lease_until > clock_timestamp()`,
          [...scopeValues(this.#scope), job.id, token],
        );
        return live.rowCount ? success(source) : failure("lease_lost");
      },
      deadline,
    );
  }

  async checkAuthority(jobId: string, token: string, deadline?: VoiceDeadline) {
    return this.#run(
      jobId,
      async (_client, job) =>
        ownsLease(job, token) ? success(undefined) : failure("lease_lost"),
      deadline,
    );
  }

  async beginInvocation(
    jobId: string,
    token: string,
    trace: GenerationTrace,
    deadline?: VoiceDeadline,
  ) {
    const metadata = generationTraceSchema.parse(trace);
    return this.#run(
      jobId,
      async (client, job) => {
        if (!ownsLease(job, token)) return failure("lease_lost");
        const {
          rows: [admitted],
        } = await client.query<{ lease_remaining_ms: number }>(
          `UPDATE handovr_m1.generation_job_attempts a
        SET invocation_entered_at=clock_timestamp(), trace=trace || $5::jsonb
        FROM handovr_m1.generation_jobs j JOIN handovr_m1.generation_sources s
          ON s.project_id=j.project_id AND s.interview_id=j.interview_id
          AND s.source_revision=j.source_revision AND s.source_review_revision=j.source_review_revision
          AND s.source_sequence=j.source_sequence
        WHERE a.project_id=$1 AND a.interview_id=$2 AND a.job_id=$3 AND a.lease_token=$4
          AND a.project_id=j.project_id AND a.interview_id=j.interview_id AND a.job_id=j.id
          AND a.artifact_worker AND a.invocation_entered_at IS NULL
          AND j.lease_until > clock_timestamp() + ($6::integer * interval '1 millisecond')
        RETURNING greatest(0, floor(extract(epoch FROM (j.lease_until - clock_timestamp())) * 1000))::integer AS lease_remaining_ms`,
          [
            ...scopeValues(this.#scope),
            jobId,
            token,
            metadata,
            artifactLimits.completionReserveMs + minimumProviderWindowMs,
          ],
        );
        return admitted
          ? success({ leaseRemainingMs: admitted.lease_remaining_ms })
          : failure("lease_lost");
      },
      deadline,
    );
  }

  async recordAttempt(
    jobId: string,
    token: string,
    trace: GenerationTrace,
    deadline?: VoiceDeadline,
  ): Promise<boolean> {
    const metadata = generationTraceSchema.parse(trace);
    // The original attempt can report redacted observations even after its lease is fenced.
    return transaction(
      this.#pool,
      async (client) => {
        const result = await client.query(
          `UPDATE handovr_m1.generation_job_attempts
        SET trace=trace || CASE WHEN trace->>'publication'='committed' THEN $5::jsonb - 'publication' ELSE $5::jsonb END
        WHERE project_id=$1 AND interview_id=$2 AND job_id=$3 AND lease_token=$4
          AND artifact_worker`,
          [...scopeValues(this.#scope), jobId, token, metadata],
        );
        return result.rowCount === 1;
      },
      generationDbBudget(deadline),
    ).catch(() => false);
  }

  async reconcileCompletion(
    input: JobCompletionInput,
    batch: PreparedArtifactBatch,
    deadline?: VoiceDeadline,
  ) {
    const receipt = issuedArtifactBatch(batch);
    if (
      !receipt ||
      receipt.jobId !== input.jobId ||
      receipt.leaseToken !== input.leaseToken
    )
      return failure("invalid_state");
    return this.#run(
      input.jobId,
      async (_client, job) => {
        if (job.lease_token !== input.leaseToken) return failure("lease_lost");
        if (job.status === "succeeded")
          return job.completion_key === input.idempotencyKey &&
            job.completion_hash === receipt.digest
            ? success("committed" as const)
            : failure("duplicate");
        return ownsLease(job, input.leaseToken)
          ? success("can_replay" as const)
          : failure("lease_lost");
      },
      deadline,
      true,
    );
  }

  async complete(
    raw: JobCompletionInput,
    batch: PreparedArtifactBatch,
    deadline?: VoiceDeadline,
  ): Promise<OperationResult<Job>> {
    const parsed = jobCompletionInputSchema.safeParse(raw);
    const receipt = issuedArtifactBatch(batch);
    if (
      !parsed.success ||
      !receipt ||
      receipt.jobId !== parsed.data.jobId ||
      receipt.leaseToken !== parsed.data.leaseToken
    )
      return failure("invalid_state");
    const input = parsed.data;
    const { digest } = receipt;
    return this.#run(
      input.jobId,
      async (client, job, state) => {
        if (job.lease_token !== input.leaseToken) return failure("lease_lost");
        const attempt = await client.query(
          `SELECT 1 FROM handovr_m1.generation_job_attempts
            WHERE project_id=$1 AND interview_id=$2 AND job_id=$3 AND lease_token=$4 AND artifact_worker`,
          [...scopeValues(this.#scope), job.id, input.leaseToken],
        );
        if (!attempt.rowCount) return failure("invalid_state");
        if (job.status === "succeeded") {
          return job.completion_key === input.idempotencyKey &&
            job.completion_hash === digest
            ? success(canonicalJob(job))
            : failure("duplicate");
        }
        if (!ownsLease(job, input.leaseToken)) return failure("lease_lost");
        const source = await generationInput(client, this.#scope, state, job);
        const records = revalidateArtifactBatch(source, batch);
        if (
          !records ||
          records.length !== artifactKinds.length ||
          artifactKinds.some(
            (type) =>
              records.filter((artifact) => artifact.type === type).length !== 1,
          )
        )
          return failure("invalid_state");

        for (const artifact of records) {
          await client.query(
            `INSERT INTO handovr_m1.artifacts (project_id, interview_id, id, job_id, kind, version, status, payload)
            VALUES ($1,$2,$3,$4,$5,$6,'draft',$7)`,
            [
              ...scopeValues(this.#scope),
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
              ...scopeValues(this.#scope),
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
            ...scopeValues(this.#scope),
            job.id,
            input.leaseToken,
            input.idempotencyKey,
            digest,
          ],
        );
        if (!completed) throw leaseExpiredDuringCompletion;
        await client.query(
          `UPDATE handovr_m1.generation_job_attempts SET trace=trace || '{"publication":"committed"}'::jsonb
          WHERE project_id=$1 AND interview_id=$2 AND job_id=$3 AND lease_token=$4`,
          [...scopeValues(this.#scope), job.id, input.leaseToken],
        );
        return success(canonicalJob(completed));
      },
      deadline,
    );
  }

  async fail(
    raw: JobCompletionInput,
    classification: "retryable" | "permanent" = "retryable",
    deadline?: VoiceDeadline,
  ): Promise<OperationResult<Job>> {
    const parsed = jobCompletionInputSchema.safeParse(raw);
    if (!parsed.success || !["retryable", "permanent"].includes(classification))
      return failure("invalid_state");
    const input = parsed.data;
    return this.#run(
      input.jobId,
      async (client, job) => {
        if (!ownsLease(job, input.leaseToken)) return failure("lease_lost");
        const retry =
          classification === "retryable" && job.attempt < maxAttempts;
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
            ...scopeValues(this.#scope),
            job.id,
            input.leaseToken,
            retry ? "pending" : "failed",
            classification,
            retry ? backoffMs * 2 ** (job.attempt - 1) : 0,
          ],
        );
        return updated ? success(canonicalJob(updated)) : failure("lease_lost");
      },
      deadline,
    );
  }
}

const leaseExpiredDuringCompletion = Symbol(
  "invalid lease during job mutation",
);
