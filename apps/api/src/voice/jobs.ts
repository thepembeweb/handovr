import { randomUUID, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { transaction } from "./postgres.js";

export const dispatchPath = "/api/internal/voice-dispatch";

export function bearerMatches(
  authorization: string | undefined,
  expected: Buffer,
) {
  const candidate = Buffer.from(authorization ?? "");
  return (
    candidate.length === expected.length && timingSafeEqual(candidate, expected)
  );
}

export function protectDispatch(
  app: FastifyInstance,
  path = dispatchPath,
  method = "GET",
) {
  app.addHook("onRequest", async (request, reply) => {
    if (
      request.routeOptions.url !== path &&
      request.raw.url?.split("?", 1)[0] !== path
    )
      return;
    reply.headers({
      "cache-control": "private, no-store, max-age=0",
      "cdn-cache-control": "no-store",
      "vercel-cdn-cache-control": "no-store",
      vary: "Authorization",
    });
    if (request.method !== method)
      return reply.header("allow", method).code(405).send();
  });
}

export async function enqueueDemoJob(pool: Pool) {
  const id = randomUUID();
  await transaction(pool, (client) =>
    client.query("INSERT INTO handovr_m1.jobs (id) VALUES ($1)", [id]),
  );
  return id;
}

export async function claimDemoJob(pool: Pool) {
  const token = randomUUID();
  const result = await transaction(pool, (client) =>
    client.query<{ id: string }>(
      `
    WITH candidate AS (
      SELECT id FROM handovr_m1.jobs
      WHERE completed_at IS NULL AND attempt < 3
        AND (lease_until IS NULL OR lease_until <= clock_timestamp())
      ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE handovr_m1.jobs AS job
    SET attempt = attempt + 1, lease_token = $1, lease_until = clock_timestamp() + interval '30 seconds'
    FROM candidate WHERE job.id = candidate.id RETURNING job.id
  `,
      [token],
    ),
  );
  const job = result.rows[0];
  return job ? { ...job, token } : undefined;
}

export async function completeDemoJob(
  pool: Pool,
  job: { id: string; token: string },
) {
  const result = await transaction(pool, (client) =>
    client.query(
      `
    UPDATE handovr_m1.jobs SET completed_at = clock_timestamp()
    WHERE id = $1 AND lease_token = $2 AND lease_until > clock_timestamp() AND completed_at IS NULL
  `,
      [job.id, job.token],
    ),
  );
  return result.rowCount === 1;
}

export function addDispatchRoute(
  app: FastifyInstance,
  pool: Pool,
  secret: string,
) {
  const expected = Buffer.from("Bearer " + secret);
  app.get(dispatchPath, { exposeHeadRoute: false }, async (request, reply) => {
    if (!bearerMatches(request.headers.authorization, expected))
      return reply.code(401).send();
    try {
      const job = await claimDemoJob(pool);
      const completed = job ? await completeDemoJob(pool, job) : false;
      app.log.info({ event: "voice_dispatch", completed });
      return reply.send({ completed });
    } catch {
      app.log.error({ event: "voice_dispatch_failure" });
      return reply.code(503).send();
    }
  });
}
