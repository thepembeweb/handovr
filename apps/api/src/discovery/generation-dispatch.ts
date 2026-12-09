import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { bearerMatches } from "../voice/jobs.js";
import {
  artifactLimits,
  type ArtifactGenerationModel,
} from "./artifact-context.js";
import {
  generateOneArtifactJob,
  type ArtifactWorkerBudget,
} from "./artifact-worker.js";
import {
  generationDispatchPath,
  generationFunctionDurationSeconds,
} from "../voice/settings.js";
export { generationDispatchPath } from "../voice/settings.js";

export function addGenerationDispatch(
  app: FastifyInstance,
  pool: Pool,
  secret: string,
  model: ArtifactGenerationModel,
  budget: ArtifactWorkerBudget,
) {
  const expected = Buffer.from("Bearer " + secret);
  app.post(
    generationDispatchPath,
    {
      // Enable Fastify's request clock even when request logging is disabled.
      onResponse: () => Promise.resolve(),
      async onRequest(request, reply) {
        const framedBody =
          request.headers["transfer-encoding"] !== undefined ||
          (request.headers["content-length"] !== undefined &&
            request.headers["content-length"] !== "0");
        if (framedBody) reply.header("connection", "close");
        if (!bearerMatches(request.headers.authorization, expected))
          return reply.code(401).send();
        if (framedBody || Object.keys(request.query ?? {}).length)
          return reply.code(400).send();
      },
    },
    async (request, reply) => {
      if (request.body !== undefined) return reply.code(400).send();
      const elapsed = reply.elapsedTime;
      const cancellation = new AbortController();
      const closed = () => {
        if (!reply.raw.writableFinished) cancellation.abort();
      };
      reply.raw.once("close", closed);
      try {
        const result = await generateOneArtifactJob(pool, model, undefined, {
          ...budget,
          deadlineMs: Math.max(
            0,
            (budget.deadlineMs ?? artifactLimits.deadlineMs) - elapsed,
          ),
          platformAt:
            performance.now() +
            generationFunctionDurationSeconds * 1000 -
            elapsed,
          signal: cancellation.signal,
        });
        return reply
          .code(result.status === "unavailable" ? 503 : 200)
          .send(result);
      } catch {
        app.log.error({ event: "artifact_dispatch_failure" });
        return reply.code(503).send();
      } finally {
        reply.raw.off("close", closed);
      }
    },
  );
}
