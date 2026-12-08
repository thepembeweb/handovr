import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { loadEnvironment, type Environment } from "./config.js";
import { redactSensitiveFields } from "./logging.js";

export async function buildApp(
  environmentInput?: Partial<Environment>,
): Promise<FastifyInstance> {
  const environment = environmentInput
    ? z
        .object({
          NODE_ENV: z
            .enum(["development", "test", "production"])
            .default("development"),
          PORT: z.coerce.number().int().positive().default(3001),
          LOG_LEVEL: z
            .enum([
              "fatal",
              "error",
              "warn",
              "info",
              "debug",
              "trace",
              "silent",
            ])
            .default("info"),
          DATABASE_URL: z.string().optional(),
          OPENAI_API_KEY: z.string().optional(),
          TWILIO_AUTH_TOKEN: z.string().optional(),
          INTERVIEW_DEFAULT_DURATION_SECONDS: z.coerce
            .number()
            .int()
            .positive()
            .default(900),
          INTERVIEW_MAX_DURATION_SECONDS: z.coerce
            .number()
            .int()
            .positive()
            .default(1800),
        })
        .parse(environmentInput)
    : loadEnvironment();

  const app = Fastify({
    logger: {
      level: environment.LOG_LEVEL,
      serializers: {
        req(request) {
          return redactSensitiveFields({
            method: request.method,
            url: request.url,
            correlationId: request.headers["x-correlation-id"],
          });
        },
      },
    },
  });

  app.addHook("onRequest", async (request, reply) => {
    const header = request.headers["x-correlation-id"];
    const correlationId =
      typeof header === "string" && header.length > 0 ? header : randomUUID();
    request.headers["x-correlation-id"] = correlationId;
    reply.header("x-correlation-id", correlationId);
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const correlationId = String(
      request.headers["x-correlation-id"] ?? "unknown",
    );
    const statusCode =
      error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    reply.status(statusCode).send({
      error: {
        code:
          statusCode === 400
            ? "INVALID_INPUT"
            : statusCode === 404
              ? "NOT_FOUND"
              : "INTERNAL_ERROR",
        message: statusCode === 500 ? "Internal server error" : error.message,
        correlationId,
      },
    });
  });

  app.get("/health", async () => ({
    status: "ok",
    app: "handovr",
    environment: environment.NODE_ENV,
  }));

  app.get("/api/v1/info", async () => ({
    name: "Handovr",
    displayName: "handovr.",
    tagline: "Human expertise. Captured.",
    apiVersion: "v1",
    providerStatus: {
      database: environment.DATABASE_URL ? "configured" : "not_configured",
      openai: environment.OPENAI_API_KEY ? "configured" : "not_configured",
      twilio: environment.TWILIO_AUTH_TOKEN ? "configured" : "not_configured",
    },
  }));

  return app;
}
