import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import {
  environmentSchema,
  loadEnvironment,
  type Environment,
} from "./config.js";
import { redactSensitiveFields } from "./logging.js";
import { addDispatchRoute, protectDispatch } from "./voice/jobs.js";
import { openAiVoiceModel, type VoiceModel } from "./voice/model.js";
import { openVoicePool, transaction } from "./voice/postgres.js";
import { addVoiceRoutes } from "./voice/routes.js";
import { addRelaySocket } from "./voice/socket.js";
import { VoiceStore } from "./voice/store.js";
import type { CompletedTurnDiscovery } from "./discovery/voice-adapter.js";
import type { DiscoveryAnalysisModel } from "@handovr/discovery/runtime";
import { createDurableVoiceDiscovery } from "./discovery/durable-runtime.js";
import { databaseBudget } from "./discovery/records.js";

export async function buildApp(
  environmentInput?: Partial<Environment>,
  voiceModel?: VoiceModel,
  localDiscovery?: CompletedTurnDiscovery,
  localDurableModel?: DiscoveryAnalysisModel,
): Promise<FastifyInstance> {
  const environment = environmentInput
    ? environmentSchema.parse(environmentInput)
    : loadEnvironment();
  const app = Fastify({
    bodyLimit: 8192,
    logger: {
      level: environment.LOG_LEVEL,
      serializers: {
        req(request) {
          return redactSensitiveFields({
            method: request.method,
            // URLs and correlation headers can carry untrusted data.
            url:
              typeof request.url === "string" &&
              ["/health", "/api/health", "/api/v1/info"].includes(request.url)
                ? request.url
                : "[redacted]",
          });
        },
      },
    },
  });

  app.addHook("onRequest", async (request, reply) => {
    const header = request.headers["x-correlation-id"];
    const correlationId =
      typeof header === "string" && /^[0-9a-f-]{36}$/i.test(header)
        ? header
        : randomUUID();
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
        message:
          statusCode >= 500 ? "Internal server error" : "Request rejected",
        correlationId,
      },
    });
  });

  const health = async () => ({
    status: "ok",
    app: "handovr",
    environment: environment.NODE_ENV,
  });
  app.get("/health", health);
  app.get("/api/health", health);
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

  protectDispatch(app);
  if (environment.voice) {
    const options = environment.voice;
    const pool = openVoicePool(options.DATABASE_URL);
    const durable = options.VOICE_DISCOVERY_MODE === "durable";
    if (durable) {
      try {
        const ready = await transaction(
          pool,
          (client) =>
            client.query(
              "SELECT version FROM handovr_m1.migrations WHERE version = 4",
            ),
          databaseBudget(),
        );
        if (!ready.rowCount) throw new Error("Missing migration");
      } catch {
        await pool.end();
        throw new Error("Durable voice requires the M3 PostgreSQL migrations");
      }
    }
    const store = new VoiceStore(
      pool,
      options.INVITATION_VERIFIER_SECRET,
      options.INVITATION_MAX_ATTEMPTS,
      durable,
    );
    addVoiceRoutes(app, options, store);
    addRelaySocket(
      app,
      options,
      store,
      voiceModel ?? openAiVoiceModel(options),
      durable
        ? createDurableVoiceDiscovery(
            pool,
            options,
            environment.NODE_ENV === "production"
              ? undefined
              : localDurableModel,
          )
        : environment.NODE_ENV === "production"
          ? undefined
          : localDiscovery,
    );
    addDispatchRoute(app, pool, options.CRON_SECRET);
    app.addHook("onClose", async () => pool.end());
  }

  return app;
}
