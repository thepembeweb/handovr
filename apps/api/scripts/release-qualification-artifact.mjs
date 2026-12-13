import { Pool } from "pg";
import { artifactKinds } from "../src/discovery/artifact-preparation.ts";
import { generateOneArtifactJob } from "../src/discovery/artifact-worker.ts";
import { pilotSha256 } from "./release-model-pilot-fixtures.mjs";

export function localArtifactDatabase(connectionString, approval) {
  const url = new URL(connectionString);
  const database = url.pathname.slice(1);
  const role = decodeURIComponent(url.username);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.search ||
    url.hash ||
    !role ||
    !/^handovr_la02_[a-z0-9_]+$/u.test(database)
  )
    throw new Error(
      "M2 requires a disposable handovr_la02_ database on loopback PostgreSQL.",
    );
  url.port ||= "5432";
  const endpointSha256 = pilotSha256(
    JSON.stringify({
      address: url.hostname,
      port: Number(url.port),
      database,
      role,
    }),
  );
  if (
    approval &&
    (database !== approval.database ||
      endpointSha256 !== approval.endpointSha256)
  )
    throw new Error(
      "M2 database endpoint or role differs from the independently reviewed fixture.",
    );
  return {
    database,
    role,
    endpointSha256,
    pool: new Pool({
      connectionString: url.toString(),
      max: 2,
      connectionTimeoutMillis: 2500,
      query_timeout: 2500,
    }),
  };
}

function fixtureScope(slot) {
  return {
    projectId: slot.source.project.id,
    interviewId: slot.source.interview.id,
    id: slot.source.job.id,
  };
}

async function verifyFixture(slot, target, signal) {
  const scope = fixtureScope(slot);
  signal.throwIfAborted();
  const preflight = await target.pool.query(
    `SELECT current_database() AS database, session_user AS role, status, attempt, idempotency_key,
       (SELECT count(*)::integer FROM handovr_m1.generation_jobs) AS jobs,
       (SELECT count(*)::integer FROM handovr_m1.interviews) AS interviews,
       (SELECT count(*)::integer FROM handovr_m1.artifacts) AS artifacts
     FROM handovr_m1.generation_jobs
     WHERE project_id = $1 AND interview_id = $2 AND id = $3`,
    [scope.projectId, scope.interviewId, scope.id],
  );
  signal.throwIfAborted();
  const row = preflight.rows[0];
  if (
    row?.database !== target.database ||
    row.role !== target.role ||
    row.status !== "pending" ||
    row.attempt !== 0 ||
    row.idempotency_key !== slot.fixtureMarker ||
    row.jobs !== 1 ||
    row.interviews !== 1 ||
    row.artifacts !== 0
  )
    throw new Error(
      "M2 requires the single unused approved synthetic generation job.",
    );
  return scope;
}

export function localArtifactQualification(connectionString) {
  new URL(connectionString);
  return {
    async preflight(slot, approval, signal) {
      const target = localArtifactDatabase(connectionString, approval);
      try {
        await verifyFixture(slot, target, signal);
      } finally {
        await target.pool.end();
      }
    },
    async run(slot, model, approval, signal) {
      const target = localArtifactDatabase(connectionString, approval);
      try {
        const scope = await verifyFixture(slot, target, signal);
        const workerStarted = performance.now();
        const result = await generateOneArtifactJob(target.pool, model, scope, {
          signal,
          deadlineMs: slot.workerMs,
          providerMs: slot.providerMs,
          inputBytes: 96000,
        });
        const timing = {
          workerMs: Math.ceil(performance.now() - workerStarted),
        };
        signal.throwIfAborted();
        if (timing.workerMs > slot.workerMs)
          return { ...timing, workerStatus: "worker_deadline_exceeded" };
        if (result.status !== "succeeded")
          return { ...timing, workerStatus: result.status };
        const readbackStarted = performance.now();
        const batch = await target.pool.query(
          `SELECT a.kind, a.payload, j.completion_hash, j.completed_at
           FROM handovr_m1.artifacts a
           JOIN handovr_m1.generation_jobs j
             ON (j.project_id, j.interview_id, j.id) = (a.project_id, a.interview_id, a.job_id)
           WHERE (a.project_id, a.interview_id, a.job_id) = ($1, $2, $3)
             AND j.status = 'succeeded' AND j.attempt = 1 ORDER BY a.kind`,
          [scope.projectId, scope.interviewId, scope.id],
        );
        signal.throwIfAborted();
        const readbackMs = Math.ceil(performance.now() - readbackStarted);
        const actual = new Set(batch.rows.map(({ kind }) => kind));
        if (
          batch.rowCount !== artifactKinds.length ||
          !artifactKinds.every((kind) => actual.has(kind))
        )
          return {
            ...timing,
            readbackMs,
            workerStatus: "publication_readback_unconfirmed",
          };
        const [
          { completion_hash: completionSha256, completed_at: completedAt },
        ] = batch.rows;
        return {
          ...timing,
          readbackMs,
          workerStatus: "succeeded",
          completion: {
            ...scope,
            attempt: 1,
            completionSha256,
            completedAt,
            artifactCount: actual.size,
          },
          artifacts: batch.rows.map(({ payload }) => payload),
        };
      } finally {
        await target.pool.end();
      }
    },
  };
}
