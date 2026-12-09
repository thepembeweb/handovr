import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { bearerMatches } from "../voice/jobs.js";
import type { ArtifactGenerationModel } from "./artifact-context.js";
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
  app.post(generationDispatchPath, async (request, reply) => {
    if (!bearerMatches(request.headers.authorization, expected))
      return reply.code(401).send();
    if (request.body !== undefined || Object.keys(request.query ?? {}).length)
      return reply.code(400).send();
    const cancellation = new AbortController();
    const closed = () => {
      if (!reply.raw.writableFinished) cancellation.abort();
    };
    reply.raw.once("close", closed);
    try {
      const result = await generateOneArtifactJob(pool, model, undefined, {
        ...budget,
        platformAt:
          performance.now() + generationFunctionDurationSeconds * 1000,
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
  });
}
