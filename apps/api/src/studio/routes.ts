import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import {
  domainIdSchema,
  studioAddParticipantSchema,
  studioArtifactHistoryQuerySchema,
  studioArtifactSchema,
  studioArtifactsSchema,
  studioClaimsSchema,
  studioCreateInterviewSchema,
  studioCreateProjectSchema,
  studioDashboardSchema,
  studioDeleteProjectSchema,
  studioDiscoverySchema,
  studioEvidenceSchema,
  studioExecutionSchema,
  studioInterviewPageSchema,
  studioInterviewSchema,
  studioInvitationSchema,
  studioJobIdSchema,
  studioLoginSchema,
  studioOffsetPageSchema,
  studioOkSchema,
  studioPageSchema,
  studioProjectDetailSchema,
  studioProjectSchema,
  studioProjectsSchema,
  studioRegenerateSchema,
  studioRegenerationSchema,
  studioReviewResultSchema,
  studioReviewSchema,
  studioRevisionRequestSchema,
  studioSequencePageSchema,
  studioSessionSchema,
  studioTraceSchema,
  studioTranscriptSchema,
  studioTurnSchema,
  participantSchema,
  type StudioSession,
} from "@handovr/contracts";
import { PostgresGenerationJobs } from "../discovery/generation-jobs.js";
import { deleteProject } from "../discovery/retention.js";
import { PostgresArtifacts, PostgresClaimReview } from "../discovery/review.js";
import { readDiscoveryTrace } from "../discovery/telemetry.js";
import { databaseBudget } from "../discovery/records.js";
import { transaction, VoiceCommitUnconfirmed } from "../voice/postgres.js";
import type { VoiceSettings } from "../voice/settings.js";
import { StudioAuth } from "./auth.js";
import { StudioError, unwrap } from "./http.js";
import {
  addParticipant,
  createProject,
  dashboard,
  listProjects,
  projectAccess,
  projectDetail,
} from "./projects.js";
import { createInterview, issueInvitation, runtimeDuration } from "./setup.js";
import {
  interviewScope,
  interviewView,
  listInterviews,
  readGenerationList,
  scopedResource,
  withInterview,
} from "./interviews.js";
import {
  artifactMetadata,
  claimPage,
  currentArtifacts,
  discovery,
  evidence,
  transcript,
  transcriptTurn,
} from "./knowledge.js";

function input<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new StudioError("invalid_input", [
    ...new Set(
      result.error.issues.map((issue) => {
        const field = issue.path[0];
        return typeof field === "string" ? field : "request";
      }),
    ),
  ]);
}
const idSchema = domainIdSchema.max(128);
const params = z.object({ id: idSchema }).strict();
const id = (request: FastifyRequest) => input(params, request.params).id;
const projectQuery = z
  .object({
    participantsAfter: idSchema.optional(),
    interviewsAfter: idSchema.optional(),
  })
  .strict();
const evidenceQuery = z
  .object({
    revision: z.coerce.number().int().min(0).max(2147483647).optional(),
  })
  .strict();
const actor = (session: StudioSession, projectId: string) => ({
  userId: session.userId,
  role: "knowledge_manager" as const,
  projectIds: [projectId],
});

type StudioOptions = {
  origin: string;
  secure: boolean;
  invitationTtl: number;
  voice: VoiceSettings | undefined;
};

export function addStudio(
  app: FastifyInstance,
  pool: Pool,
  options: StudioOptions,
) {
  const { voice } = options;
  const maxDuration = voice ? runtimeDuration(voice) : 0;
  const generationEnabled = voice?.ARTIFACT_GENERATION_ENABLED === "true";
  const auth = new StudioAuth(pool, options.origin, options.secure);
  const artifacts = new PostgresArtifacts(pool);
  const review = new PostgresClaimReview(pool);
  void app.register(async (server) => {
    server.addHook("onRequest", async (_request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      reply.header("X-Content-Type-Options", "nosniff");
      reply.header("Referrer-Policy", "no-referrer");
    });
    server.setErrorHandler((error, request, reply) => {
      const rejection =
        error instanceof StudioError
          ? error
          : new StudioError(
              error instanceof VoiceCommitUnconfirmed
                ? "commit_unconfirmed"
                : error.statusCode && error.statusCode < 500
                  ? "invalid_input"
                  : "persistence_failure",
            );
      return rejection.send(request, reply);
    });
    const route = <T extends z.ZodType>(
      method: "GET" | "POST" | "DELETE",
      url: string,
      schema: T,
      handler: (
        request: FastifyRequest,
        session: StudioSession,
        reply: FastifyReply,
      ) => Promise<unknown>,
    ) =>
      server.route({
        method,
        url,
        handler: async (request, reply) => {
          const session = await auth.session(request);
          if (!session) throw new StudioError("unauthenticated");
          if (method !== "GET" && !auth.checkCsrf(request, session))
            throw new StudioError("csrf_denied");
          return schema.parse(await handler(request, session, reply));
        },
      });
    const requireVoice = () => {
      if (!voice) throw new StudioError("voice_unavailable");
      return voice;
    };

    server.post("/api/auth/login", async (request, reply) => {
      if (!auth.checkOrigin(request)) throw new StudioError("csrf_denied");
      const { username, password } = input(studioLoginSchema, request.body);
      const result = await auth.login(request, reply, username, password);
      if (result === "limited") {
        reply.header("Retry-After", "900");
        throw new StudioError("login_limited");
      }
      if (result === "invalid") throw new StudioError("login_invalid");
      return studioSessionSchema.parse(result);
    });
    route(
      "GET",
      "/api/auth/session",
      studioSessionSchema,
      async (_request, session) => session,
    );
    route(
      "POST",
      "/api/auth/logout",
      studioOkSchema,
      async (request, _session, reply) => {
        await auth.logout(request, reply);
        return { ok: true };
      },
    );

    route(
      "GET",
      "/api/dashboard",
      studioDashboardSchema,
      async (request, session) => {
        const { projectId } = input(
          z.object({ projectId: idSchema.optional() }).strict(),
          request.query,
        );
        if (projectId)
          await transaction(
            pool,
            (client) => projectAccess(client, session.userId, projectId),
            databaseBudget(),
          );
        return dashboard(pool, session.userId, projectId);
      },
    );
    route(
      "GET",
      "/api/projects",
      studioProjectsSchema,
      async (request, session) =>
        listProjects(
          pool,
          session.userId,
          input(studioPageSchema, request.query),
          maxDuration,
        ),
    );
    route(
      "POST",
      "/api/projects",
      studioProjectSchema,
      async (request, session) =>
        createProject(
          pool,
          session.userId,
          input(studioCreateProjectSchema, request.body),
        ),
    );
    route(
      "GET",
      "/api/projects/:id",
      studioProjectDetailSchema,
      async (request, session) => {
        const page = input(projectQuery, request.query);
        return projectDetail(
          pool,
          session.userId,
          id(request),
          input(studioPageSchema, { after: page.participantsAfter }),
          input(studioPageSchema, { after: page.interviewsAfter }),
          maxDuration,
        );
      },
    );
    route(
      "DELETE",
      "/api/projects/:id",
      studioOkSchema,
      async (request, session) => {
        const projectId = id(request);
        const { confirmation, expectedRevision } = input(
          studioDeleteProjectSchema,
          request.body,
        );
        if (confirmation !== projectId)
          throw new StudioError("invalid_input", ["confirmation"]);
        await transaction(
          pool,
          (client) => projectAccess(client, session.userId, projectId),
          databaseBudget(),
        );
        unwrap(
          await deleteProject(pool, {
            projectId,
            expectedRevision,
            actor: actor(session, projectId),
          }),
        );
        return { ok: true };
      },
    );
    route(
      "POST",
      "/api/projects/:id/participants",
      participantSchema,
      async (request, session) =>
        addParticipant(
          pool,
          session.userId,
          id(request),
          input(studioAddParticipantSchema, request.body),
        ),
    );
    route(
      "POST",
      "/api/projects/:id/interviews",
      studioInterviewSchema,
      async (request, session) =>
        createInterview(
          pool,
          session.userId,
          id(request),
          input(studioCreateInterviewSchema, request.body),
          requireVoice(),
        ),
    );

    route(
      "GET",
      "/api/interviews",
      studioInterviewPageSchema,
      async (request, session) =>
        listInterviews(
          pool,
          session.userId,
          input(studioPageSchema, request.query),
          maxDuration,
        ),
    );
    route(
      "GET",
      "/api/interviews/:id",
      studioInterviewSchema,
      async (request, session) =>
        withInterview(pool, session.userId, id(request), async (_client, row) =>
          interviewView(row, maxDuration),
        ),
    );
    route(
      "POST",
      "/api/interviews/:id/invitations",
      studioInvitationSchema,
      async (request, session) => {
        const { expectedRevision } = input(
          studioRevisionRequestSchema,
          request.body,
        );
        const scope = await withInterview(
          pool,
          session.userId,
          id(request),
          async (_client, row) => interviewScope(row),
        );
        return issueInvitation(
          pool,
          scope,
          session.userId,
          expectedRevision,
          requireVoice(),
          options.invitationTtl,
        );
      },
    );
    route(
      "GET",
      "/api/interviews/:id/discovery",
      studioDiscoverySchema,
      async (request, session) =>
        discovery(
          pool,
          session.userId,
          id(request),
          input(studioOffsetPageSchema, request.query),
        ),
    );
    route(
      "GET",
      "/api/interviews/:id/transcript",
      studioTranscriptSchema,
      async (request, session) =>
        transcript(
          pool,
          session.userId,
          id(request),
          input(studioSequencePageSchema, request.query),
        ),
    );
    server.get(
      "/api/interviews/:id/transcript/:turn",
      async (request, reply) => {
        const session = await auth.session(request);
        if (!session) throw new StudioError("unauthenticated");
        const edge = input(
          z.object({ id: idSchema, turn: idSchema }).strict(),
          request.params,
        );
        return reply.send(
          studioTurnSchema.parse(
            await transcriptTurn(pool, session.userId, edge.id, edge.turn),
          ),
        );
      },
    );
    route(
      "GET",
      "/api/interviews/:id/claims",
      studioClaimsSchema,
      async (request, session) =>
        claimPage(
          pool,
          session.userId,
          id(request),
          input(studioPageSchema, request.query),
        ),
    );
    route(
      "GET",
      "/api/claims/:id",
      studioEvidenceSchema,
      async (request, session) =>
        evidence(
          pool,
          session.userId,
          id(request),
          input(evidenceQuery, request.query).revision,
        ),
    );
    route(
      "POST",
      "/api/claims/:id/review",
      studioReviewResultSchema,
      async (request, session) => {
        const claimId = id(request);
        const action = input(studioReviewSchema, request.body);
        const scope = await scopedResource(
          pool,
          session.userId,
          "claims",
          claimId,
        );
        await withInterview(
          pool,
          session.userId,
          scope.interviewId,
          async () => undefined,
          true,
        );
        return unwrap(
          await review.reviewAndInvalidate({
            ...scope,
            claimId,
            expectedRevision: action.expectedRevision,
            reviewer: actor(session, scope.projectId),
            action: {
              ...action,
              targetId: claimId,
              reviewerId: session.userId,
              timestamp: new Date().toISOString(),
            },
          }),
        );
      },
    );

    route(
      "GET",
      "/api/interviews/:id/artifacts",
      studioArtifactsSchema,
      async (request, session) => {
        const { job } = input(
          z.object({ job: idSchema.optional() }).strict(),
          request.query,
        );
        return withInterview(
          pool,
          session.userId,
          id(request),
          (client, row) => currentArtifacts(client, row, job),
          true,
        );
      },
    );
    route(
      "GET",
      "/api/interviews/:id/artifacts/history",
      studioArtifactsSchema,
      async (request, session) => {
        const { kind, before } = input(
          studioArtifactHistoryQuerySchema,
          request.query,
        );
        const scope = await withInterview(
          pool,
          session.userId,
          id(request),
          async (_client, row) => interviewScope(row),
          true,
        );
        const versions = unwrap(await artifacts.history(scope, kind, before));
        return {
          items: versions.map(artifactMetadata),
          before:
            versions.length === 20 ? (versions.at(-1)?.version ?? null) : null,
        };
      },
    );
    route(
      "GET",
      "/api/artifacts/:id",
      studioArtifactSchema,
      async (request, session) => {
        const artifactId = id(request);
        const scope = await scopedResource(
          pool,
          session.userId,
          "artifacts",
          artifactId,
        );
        await withInterview(
          pool,
          session.userId,
          scope.interviewId,
          async () => undefined,
          true,
        );
        const artifact = unwrap(await artifacts.find(scope, artifactId));
        const current = await withInterview(
          pool,
          session.userId,
          scope.interviewId,
          currentArtifacts,
          true,
        );
        return {
          artifact,
          current: current.items.some((item) => item.id === artifactId),
        };
      },
    );
    route(
      "GET",
      "/api/interviews/:id/regeneration",
      studioRegenerationSchema,
      async (request, session) => {
        const scope = await withInterview(
          pool,
          session.userId,
          id(request),
          async (_client, row) => interviewScope(row),
          true,
        );
        const requirements = await new PostgresGenerationJobs(
          pool,
          scope,
        ).listRegenerationRequirements();
        return {
          enabled: generationEnabled,
          items: requirements.map((row) => ({
            discoveryRevision: row.discovery_revision,
            reviewRevision: row.review_revision,
            sourceSequence: row.source_sequence,
            previousJobId: row.previous_job_id,
            status: row.status,
            jobId: row.authorized_job_id,
            authorizedAt: row.authorized_at?.toISOString() ?? null,
          })),
        };
      },
    );
    route(
      "POST",
      "/api/interviews/:id/regenerate",
      studioJobIdSchema,
      async (request, session) => {
        const command = input(studioRegenerateSchema, request.body);
        const scope = await withInterview(
          pool,
          session.userId,
          id(request),
          async (_client, row) => interviewScope(row),
          true,
        );
        if (!generationEnabled) throw new StudioError("generation_unavailable");
        return unwrap(
          await new PostgresGenerationJobs(pool, scope).authorizeRegeneration({
            ...command,
            actor: actor(session, scope.projectId),
          }),
        );
      },
    );
    route(
      "GET",
      "/api/interviews/:id/trace",
      studioTraceSchema,
      async (request, session) => {
        const page = input(studioOffsetPageSchema, request.query);
        const { scope, generation } = await withInterview(
          pool,
          session.userId,
          id(request),
          async (client, row) => {
            const scope = interviewScope(row);
            return {
              scope,
              generation: await readGenerationList(client, scope),
            };
          },
          true,
        );
        const rows = await readDiscoveryTrace(pool, scope, page.limit + 1, {
          offset: page.after,
          requireConsent: true,
        });
        return {
          generation,
          after: rows.length > page.limit ? page.after + page.limit : null,
          discovery: rows.slice(0, page.limit).map((row) => ({
            turnId: row.turn_id,
            stage: row.stage,
            elapsedMs: row.elapsed_ms,
            recordedAt: row.recorded_at.toISOString(),
            metadata: row.metadata ?? {},
          })),
        };
      },
    );
    server.get("/api/interviews/:id/execution/:job", async (request, reply) => {
      const session = await auth.session(request);
      if (!session) throw new StudioError("unauthenticated");
      const edge = input(
        z.object({ id: idSchema, job: idSchema }).strict(),
        request.params,
      );
      const scope = await withInterview(
        pool,
        session.userId,
        edge.id,
        async (_client, row) => interviewScope(row),
        true,
      );
      const rows = await new PostgresGenerationJobs(pool, scope).readExecution(
        edge.job,
      );
      if (!rows.length) throw new StudioError("not_found");
      return reply.send(
        studioExecutionSchema.parse(
          rows.map((row) => ({
            status: row.status,
            attempt: row.attempt,
            failure: row.failure,
            discoveryRevision: row.source_revision,
            reviewRevision: row.source_review_revision,
            sourceSequence: row.source_sequence,
            reservationAt: row.invocation_entered_at?.toISOString() ?? null,
            trace: row.trace,
          })),
        ),
      );
    });
  });
}
