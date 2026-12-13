import { Pool } from "pg";
import { artifactKinds } from "../src/discovery/artifact-preparation.ts";
import { generateOneArtifactJob } from "../src/discovery/artifact-worker.ts";

export function localArtifactDatabase(connectionString, approvedDatabase) {
  const url = new URL(connectionString);
  const database = url.pathname.slice(1);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.search ||
    url.hash ||
    !/^handovr_la02_[a-z0-9_]+$/u.test(database)
  )
    throw new Error(
      "M2 requires a disposable handovr_la02_ database on loopback PostgreSQL.",
    );
  if (approvedDatabase !== undefined && database !== approvedDatabase)
    throw new Error(
      "M2 database differs from the independently reviewed fixture.",
    );
  return {
    database,
    pool: new Pool({
      connectionString,
      max: 2,
      connectionTimeoutMillis: 2500,
      query_timeout: 2500,
    }),
  };
}

export function localArtifactQualification(connectionString) {
  new URL(connectionString); // Reject a missing or invalid target without creating a pool.
  return async (slot, model, approvedDatabase, signal) => {
    const { pool } = localArtifactDatabase(connectionString, approvedDatabase);
    const { project, interview, job } = slot.source;
    const scope = {
      projectId: project.id,
      interviewId: interview.id,
      id: job.id,
    };
    const args = [scope.projectId, scope.interviewId, scope.id];
    try {
      signal.throwIfAborted();
      const preflight = await pool.query(
        `SELECT status, attempt,
           (SELECT count(*)::integer FROM handovr_m1.generation_jobs) AS jobs,
           (SELECT count(*)::integer FROM handovr_m1.interviews) AS interviews,
           (SELECT count(*)::integer FROM handovr_m1.artifacts) AS artifacts
         FROM handovr_m1.generation_jobs
         WHERE project_id = $1 AND interview_id = $2 AND id = $3`,
        args,
      );
      const row = preflight.rows[0];
      if (
        row?.status !== "pending" ||
        row.attempt !== 0 ||
        row.jobs !== 1 ||
        row.interviews !== 1 ||
        row.artifacts !== 0
      )
        throw new Error(
          "M2 requires the single unused synthetic generation job.",
        );
      const result = await generateOneArtifactJob(pool, model, scope, {
        signal,
        deadlineMs: 115000,
        providerMs: 95000,
        inputBytes: 96000,
      });
      signal.throwIfAborted();
      if (result.status !== "succeeded") return undefined;
      const batch = await pool.query(
        `SELECT a.kind, a.payload FROM handovr_m1.artifacts a
         JOIN handovr_m1.generation_jobs j
           ON (j.project_id, j.interview_id, j.id) = (a.project_id, a.interview_id, a.job_id)
         WHERE (a.project_id, a.interview_id, a.job_id) = ($1, $2, $3)
           AND j.status = 'succeeded' AND j.attempt = 1 ORDER BY a.kind`,
        args,
      );
      const actual = new Set(batch.rows.map(({ kind }) => kind));
      if (
        batch.rowCount !== artifactKinds.length ||
        !artifactKinds.every((kind) => actual.has(kind))
      )
        return undefined;
      return { artifacts: batch.rows.map(({ payload }) => payload) };
    } finally {
      await pool.end();
    }
  };
}
