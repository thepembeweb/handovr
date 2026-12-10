import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  participantSchema,
  studioArtifactsSchema,
  studioClaimsSchema,
  studioDashboardSchema,
  studioDiscoverySchema,
  studioEvidenceSchema,
  studioInterviewSchema,
  studioInvitationSchema,
  studioProjectSchema,
  studioRegenerateSchema,
  studioRegenerationSchema,
  studioSessionSchema,
  type StudioSession,
} from "@handovr/contracts";
import { buildApp } from "../src/app.js";
import { provisionManager } from "../src/studio/auth.js";
import { openVoicePool } from "../src/voice/postgres.js";
import {
  migrateDatabase,
  migrateStudio,
  migrateVoice,
} from "../src/voice/operators.js";
import { VoiceStore } from "../src/voice/store.js";
import { config, sid } from "./voice-fixtures.js";
import {
  competingText,
  dispatchArtifacts,
  exceptionText,
  processText,
  scratchStudioDatabase,
  signedInterview,
  studioFixture,
  studioOrigin,
} from "./studio-fixture.js";

const run = process.env.M1_TEST_DATABASE_URL ? describe : describe.skip;
type Auth = { cookie: string; session: StudioSession };
type Method = "GET" | "POST" | "DELETE";

async function login(
  app: FastifyInstance,
  credentials: { username: string; password: string },
): Promise<Auth> {
  const result = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    headers: { origin: studioOrigin },
    payload: credentials,
  });
  expect(result.statusCode).toBe(200);
  expect(result.headers["cache-control"]).toBe("private, no-store");
  const cookie = String(result.headers["set-cookie"]);
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("SameSite=Strict");
  return {
    cookie: cookie.split(";")[0]!,
    session: studioSessionSchema.parse(result.json()),
  };
}

run("M5 Studio on disposable PostgreSQL", () => {
  let fixture: Awaited<ReturnType<typeof studioFixture>>;
  let manager: Auth;
  let second: Auth;
  beforeAll(async () => {
    fixture = await studioFixture();
    manager = await login(fixture.app, fixture.credentials);
    second = await login(fixture.app, fixture.outsider);
  }, 15000);
  afterAll(async () => {
    await fixture?.close();
  }, 15000);

  const send = (
    method: Method,
    url: string,
    payload?: object,
    auth = manager,
    override: Record<string, string> = {},
  ) =>
    fixture.app.inject({
      method,
      url,
      ...(payload && { payload }),
      headers: {
        origin: studioOrigin,
        cookie: auth.cookie,
        "x-csrf-token": auth.session.csrfToken,
        ...override,
      },
    });
  const newProject = async (auth = manager, name = "Supplier onboarding") => {
    const response = await send(
      "POST",
      "/api/projects",
      {
        requestId: randomUUID(),
        name,
        objective: "Capture supplier checks and emergency approval.",
        discoveryProfileId: "business-process-v1",
      },
      auth,
    );
    expect(response.statusCode).toBe(200);
    return studioProjectSchema.parse(response.json());
  };
  const newInterview = async (projectId: string, auth = manager) => {
    const participantResponse = await send(
      "POST",
      "/api/projects/" + projectId + "/participants",
      { requestId: randomUUID(), displayName: "Synthetic SME" },
      auth,
    );
    expect(participantResponse.statusCode).toBe(200);
    const participant = participantSchema.parse(participantResponse.json());
    const interview = await send(
      "POST",
      "/api/projects/" + projectId + "/interviews",
      {
        requestId: randomUUID(),
        participantId: participant.id,
        durationSeconds: 240,
      },
      auth,
    );
    expect(interview.statusCode).toBe(200);
    return studioInterviewSchema.parse(interview.json());
  };
  const invite = async (
    id: string,
    expectedRevision: number,
    auth = manager,
  ) => {
    const response = await send(
      "POST",
      "/api/interviews/" + id + "/invitations",
      { expectedRevision },
      auth,
    );
    expect(response.statusCode).toBe(200);
    return studioInvitationSchema.parse(response.json());
  };

  it("authenticates across invocations and revokes token rotation, logout and expiry", async () => {
    const missing = await fixture.app.inject({ url: "/api/projects" });
    expect(missing.statusCode).toBe(401);
    const replacement = await send(
      "POST",
      "/api/auth/login",
      fixture.credentials,
    );
    expect(replacement.statusCode).toBe(200);
    expect((await send("GET", "/api/projects")).statusCode).toBe(401);
    manager = {
      cookie: String(replacement.headers["set-cookie"]).split(";")[0]!,
      session: studioSessionSchema.parse(replacement.json()),
    };
    expect((await send("GET", "/api/auth/session")).json().userId).toBe(
      fixture.userId,
    );
    let third = await login(fixture.app, fixture.outsider);
    expect(
      (await send("POST", "/api/auth/logout", undefined, third)).statusCode,
    ).toBe(200);
    expect(
      (await send("GET", "/api/projects", undefined, third)).statusCode,
    ).toBe(401);
    third = await login(fixture.app, fixture.outsider);
    await fixture.db.pool.query(
      "UPDATE handovr_m1.studio_sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE user_id=$1",
      [fixture.outsiderId],
    );
    expect(
      (await send("GET", "/api/projects", undefined, third)).statusCode,
    ).toBe(401);
    second = await login(fixture.app, fixture.outsider);
  });

  it("denies CSRF, validates client input and redacts and rate-limits failed authentication", async () => {
    const invalid = async (password: string, username = "does-not-exist") =>
      fixture.app.inject({
        method: "POST",
        url: "/api/auth/login",
        headers: { origin: studioOrigin },
        payload: { username, password },
      });
    const first = await invalid("wrong", fixture.credentials.username);
    const unknown = await invalid("wrong");
    expect(first.statusCode).toBe(401);
    expect(unknown.json().error.message).toBe(first.json().error.message);
    expect(first.body).not.toContain(fixture.credentials.username);
    expect(first.body).not.toContain("wrong");
    for (let index = 0; index < 7; index++)
      expect((await invalid("wrong")).statusCode).toBe(401);
    expect((await invalid("wrong")).statusCode).toBe(429);
    expect(
      (
        await send("POST", "/api/projects", {}, manager, {
          "x-csrf-token": "invalid",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await send("POST", "/api/projects", {}, manager, {
          origin: "https://outside.example",
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await send("POST", "/api/projects", {
          role: "knowledge_manager",
          projectIds: ["project:outside"],
        })
      ).statusCode,
    ).toBe(400);
    const invalidPage = await send("GET", "/api/projects?limit=500");
    expect(invalidPage.statusCode).toBe(400);
    expect(invalidPage.json().error.correlationId).toBe(
      invalidPage.headers["x-correlation-id"],
    );
  });

  it("creates project and participant idempotently, bounds pagination and denies forged membership", async () => {
    const key = randomUUID();
    const body = {
      requestId: key,
      name: "Incident management",
      objective: "Document incident escalation",
      discoveryProfileId: "business-process-v1",
    };
    const pair = await Promise.all([
      send("POST", "/api/projects", body),
      send("POST", "/api/projects", body),
    ]);
    expect(pair.map((item) => item.statusCode)).toEqual([200, 200]);
    const project = studioProjectSchema.parse(pair[0]?.json());
    expect(pair[1]?.json()).toEqual(project);
    expect(
      (
        await send("POST", "/api/projects", {
          ...body,
          name: "Different title",
        })
      ).statusCode,
    ).toBe(409);
    const participant = { requestId: randomUUID(), displayName: "Alex Morgan" };
    const requests = await Promise.all([
      send(
        "POST",
        "/api/projects/" + project.id + "/participants",
        participant,
      ),
      send(
        "POST",
        "/api/projects/" + project.id + "/participants",
        participant,
      ),
    ]);
    expect(requests[0]?.json()).toEqual(requests[1]?.json());
    expect(
      (
        await send("GET", "/api/projects/" + project.id, undefined, second, {
          "x-project-ids": project.id,
          "x-role": "knowledge_manager",
        })
      ).statusCode,
    ).toBe(404);
    const other = await newProject(second, "Unrelated project");
    expect(
      (
        await send(
          "POST",
          "/api/projects/" + other.id + "/interviews",
          {
            requestId: randomUUID(),
            participantId: participantSchema.parse(requests[0]?.json()).id,
            durationSeconds: 200,
          },
          second,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      studioDashboardSchema.parse((await send("GET", "/api/dashboard")).json())
        .projects,
    ).toBe(1);
  });

  it("fences invitation races, expires and invalidates the old code and denies active deletion", async () => {
    const project = await newProject();
    const interview = await newInterview(project.id);
    const base = "/api/interviews/" + interview.id;
    expect(interview.invitationStatus).toBe("not_issued");
    expect((await send("GET", base + "/transcript")).statusCode).toBe(409);
    expect(
      (
        await send(
          "POST",
          base + "/invitations",
          { expectedRevision: 0 },
          second,
        )
      ).statusCode,
    ).toBe(404);
    const requests = await Promise.all([
      send("POST", base + "/invitations", { expectedRevision: 0 }),
      send("POST", base + "/invitations", { expectedRevision: 0 }),
    ]);
    expect(requests.map((item) => item.statusCode).sort()).toEqual([200, 409]);
    const initial = studioInvitationSchema.parse(
      requests.find((item) => item.statusCode === 200)?.json(),
    );
    expect(initial.durationSeconds).toBe(240);
    const detail = await send("GET", base);
    expect(detail.body).not.toContain(initial.code);
    expect(detail.body).not.toMatch(/verifier|selector|sessionSid/);
    const voice = new VoiceStore(
      fixture.db.pool,
      config.INVITATION_VERIFIER_SECRET,
      5,
      true,
    );
    await fixture.db.pool.query(
      "UPDATE handovr_m1.interviews SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
      [interview.id],
    );
    expect((await send("GET", base)).json().invitationStatus).toBe("expired");
    async function admit(code: string) {
      const call = sid();
      const first = await voice.inbound(call);
      if (first.kind !== "initial") throw new Error("Missing admission step");
      return voice.admit(call, first.step, code);
    }
    expect((await admit(initial.code)).kind).toBe("retry");
    const replacement = await invite(
      interview.id,
      studioInterviewSchema.parse(detail.json()).revision,
    );
    expect((await admit(initial.code)).kind).toBe("retry");
    expect((await admit(replacement.code)).kind).toBe("consent");
    expect((await admit(replacement.code)).kind).toBe("retry");
    expect((await send("GET", base)).json().invitationStatus).toBe("consumed");
    const fresh = studioProjectSchema.parse(
      (await send("GET", "/api/projects/" + project.id)).json().project,
    );
    expect(
      (
        await send("DELETE", "/api/projects/" + project.id, {
          expectedRevision: fresh.revision,
          confirmation: project.id,
        })
      ).statusCode,
    ).toBe(409);
    expect(fixture.invocations).toBe(0);
  });

  it("scopes evidence, reviews exact revisions, publishes replacements and deletes only the owned project", async () => {
    const project = await newProject();
    const interview = await newInterview(project.id);
    const base = "/api/interviews/" + interview.id;
    const invitation = await invite(interview.id, 0);
    const call = await signedInterview(fixture.app, invitation.code);
    expect(await dispatchArtifacts(fixture.app)).toBe("succeeded");
    const outputs = studioArtifactsSchema.parse(
      (await send("GET", base + "/artifacts")).json(),
    );
    expect(outputs.items).toHaveLength(6);
    expect(outputs.items.map((item) => item.type).sort()).toEqual([
      "business_rules",
      "interview_summary",
      "knowledge_document",
      "knowledge_gap_report",
      "knowledge_graph",
      "process_workflow",
    ]);
    const claims = studioClaimsSchema.parse(
      (await send("GET", base + "/claims")).json(),
    );
    expect(claims.items).toHaveLength(5);
    const discovery = studioDiscoverySchema.parse(
      (await send("GET", base + "/discovery")).json(),
    );
    expect(discovery.contradictions).toHaveLength(1);
    expect(discovery.gaps).toContainEqual(
      expect.objectContaining({
        dimensionId: "ownership",
        description: "Expiry enforcement ownership is unknown.",
        status: "open",
      }),
    );
    const supplierSources = new Map([
      ["Procurement checks SAP for duplicates.", processText],
      ["Finance verifies supplier banking details.", processText],
      [
        "Emergency supplier activation requires both Finance and Procurement approval.",
        exceptionText,
      ],
      ["Emergency supplier approval expires after 30 days.", exceptionText],
      [competingText, competingText],
    ]);
    expect(claims.items.map(({ claim }) => claim.statement).sort()).toEqual(
      [...supplierSources.keys()].sort(),
    );
    for (const { claim } of claims.items) {
      const evidence = studioEvidenceSchema.parse(
        (await send("GET", "/api/claims/" + claim.id + "?revision=0")).json(),
      );
      expect(evidence.turns.map((turn) => turn.text)).toEqual([
        supplierSources.get(claim.statement),
      ]);
      expect(evidence.turns.map((turn) => turn.id)).toEqual(
        claim.sourceTurnIds,
      );
    }
    const claim = claims.items.find((item) =>
      item.claim.statement.includes("30 days"),
    )!.claim;
    const artifact = outputs.items.find(
      (item) => item.type === "knowledge_document",
    )!;
    const claimBase = "/api/claims/" + claim.id;
    const evidence = studioEvidenceSchema.parse(
      (await send("GET", claimBase + "?revision=0")).json(),
    );
    expect(evidence.turns.map((turn) => turn.text)).toEqual([exceptionText]);
    for (const route of [
      base,
      base + "/trace",
      base + "/transcript",
      base + "/discovery",
      base + "/claims",
      base + "/artifacts",
      base + "/regeneration",
      claimBase,
      "/api/artifacts/" + artifact.id,
    ]) {
      expect((await send("GET", route, undefined, second)).statusCode).toBe(
        404,
      );
    }
    expect(
      (
        await send(
          "POST",
          claimBase + "/review",
          { action: "approve", expectedRevision: 0 },
          second,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await send("POST", claimBase + "/review", {
          action: "approve",
          expectedRevision: 0,
          reviewerId: fixture.outsiderId,
        })
      ).statusCode,
    ).toBe(400);
    const reviewed = await Promise.all(
      [1, 2].map(() =>
        send("POST", claimBase + "/review", {
          action: "approve",
          expectedRevision: 0,
        }),
      ),
    );
    expect(reviewed.map((item) => item.statusCode).sort()).toEqual([200, 409]);
    expect(
      reviewed.find((item) => item.statusCode === 200)?.json().auditEvent
        .reviewerId,
    ).toBe(fixture.userId);
    expect(
      studioEvidenceSchema.parse(
        (await send("GET", claimBase + "?revision=0")).json(),
      ).claim.reviewStatus,
    ).toBe("draft");
    expect(
      (await send("GET", "/api/artifacts/" + artifact.id)).json().artifact
        .reviewStatus,
    ).toBe("stale");
    const requirements = studioRegenerationSchema.parse(
      (await send("GET", base + "/regeneration")).json(),
    );
    const active = requirements.items.find(
      (item) => item.status === "awaiting_authorization",
    )!;
    const command = {
      discoveryRevision: active.discoveryRevision,
      reviewRevision: active.reviewRevision,
      sourceSequence: active.sourceSequence,
      previousJobId: active.previousJobId,
    };
    expect(studioRegenerateSchema.parse(command)).toEqual(command);
    expect(
      (await send("POST", base + "/regenerate", command, second)).statusCode,
    ).toBe(404);
    expect(
      (
        await send("POST", base + "/regenerate", {
          ...command,
          reviewRevision: 0,
        })
      ).statusCode,
    ).toBe(409);
    const jobs = await Promise.all([
      send("POST", base + "/regenerate", command),
      send("POST", base + "/regenerate", command),
    ]);
    expect(jobs.map((item) => item.statusCode)).toEqual([200, 200]);
    expect(jobs[0]?.json()).toEqual(jobs[1]?.json());
    expect(fixture.invocations).toBe(1);
    expect(await dispatchArtifacts(fixture.app)).toBe("succeeded");
    const history = studioArtifactsSchema.parse(
      (
        await send("GET", base + "/artifacts/history?kind=knowledge_document")
      ).json(),
    );
    expect(history.items.map((item) => item.version)).toEqual([2, 1]);
    expect(
      (await send("GET", "/api/artifacts/" + artifact.id)).json().current,
    ).toBe(false);
    expect((await send("GET", base + "/trace?limit=1")).json().after).toBe(1);
    const alternate = claims.items.find((item) =>
      item.claim.statement.includes("45 days"),
    )!.claim;
    const rejected = await send(
      "POST",
      "/api/claims/" + alternate.id + "/review",
      {
        action: "reject",
        expectedRevision: 0,
        explanation: "Conflicting account requires verification.",
      },
    );
    expect(rejected.json().claim.reviewStatus).toBe("rejected");
    const approval = claims.items.find((item) =>
      item.claim.statement.includes("requires both"),
    )!.claim;
    const clarification = await send(
      "POST",
      "/api/claims/" + approval.id + "/review",
      { action: "request_clarification", expectedRevision: 0 },
    );
    expect(clarification.json().claim.reviewStatus).toBe(
      "clarification_requested",
    );
    const operational = claims.items.find((item) =>
      item.claim.statement.includes("SAP"),
    )!.claim;
    const edit = await send(
      "POST",
      "/api/claims/" + operational.id + "/review",
      {
        action: "edit",
        expectedRevision: 0,
        editedValue: {
          statement: operational.statement,
          uncertainty: "Confirm who runs the SAP check outside business hours.",
        },
      },
    );
    expect(edit.json().claim).toMatchObject({
      reviewStatus: "draft",
      supersedesClaimId: operational.id,
      sourceTurnIds: operational.sourceTurnIds,
    });
    expect(edit.json().claim.id).not.toBe(operational.id);
    expect(fixture.invocations).toBe(2);
    const voice = new VoiceStore(
      fixture.db.pool,
      config.INVITATION_VERIFIER_SECRET,
      5,
      true,
    );
    const row = (
      await fixture.db.pool.query<{
        session_sid: string;
        revision: number;
        state: { startedAt: string };
        live_until: Date;
        trace_id: string;
      }>(
        `SELECT i.session_sid,i.revision,i.state,i.live_until,c.trace_id FROM handovr_m1.interviews i
       JOIN handovr_m1.calls c ON c.sid=i.call_sid WHERE i.id=$1`,
        [interview.id],
      )
    ).rows[0]!;
    await voice.withdrawConsent(
      {
        projectId: project.id,
        interviewId: interview.id,
        callSid: call,
        sessionSid: row.session_sid,
        traceId: row.trace_id,
        revision: row.revision,
        startedAt: Date.parse(row.state.startedAt),
        liveUntil: row.live_until.getTime(),
      },
      9998,
    );
    expect((await send("GET", base)).json().consentStatus).toBe("withdrawn");
    for (const route of [
      base + "/transcript",
      base + "/trace",
      base + "/regeneration",
      claimBase,
      "/api/artifacts/" + artifact.id,
    ])
      expect((await send("GET", route)).json().error.code).toBe(
        "consent_withdrawn",
      );
    const fresh = studioProjectSchema.parse(
      (await send("GET", "/api/projects/" + project.id)).json().project,
    );
    const other = await newProject(second, "Retained");
    expect(
      (
        await send("DELETE", "/api/projects/" + project.id, {
          expectedRevision: fresh.revision,
          confirmation: project.id,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await send("GET", "/api/projects/" + other.id, undefined, second))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await fixture.db.pool.query(
          "SELECT id FROM handovr_m1.artifacts WHERE project_id=$1",
          [project.id],
        )
      ).rowCount,
    ).toBe(0);
  }, 25000);
});

run("Migration 007 PostgreSQL compatibility", () => {
  it("rolls back all DDL on a conflict and retries from the prior ledger", async () => {
    const db = await scratchStudioDatabase();
    try {
      await migrateDatabase(db.pool);
      await db.pool.query(
        "CREATE TABLE handovr_m1.studio_sessions(sentinel text)",
      );
      await expect(migrateStudio(db.pool)).rejects.toMatchObject({
        code: "42P07",
      });
      expect(
        (
          await db.pool.query(
            "SELECT to_regclass('handovr_m1.studio_credentials') AS credentials",
          )
        ).rows,
      ).toEqual([{ credentials: null }]);
      expect(
        (
          await db.pool.query(
            "SELECT max(version)::int AS version FROM handovr_m1.migrations",
          )
        ).rows,
      ).toEqual([{ version: 6 }]);
      await db.pool.query(
        "ALTER TABLE handovr_m1.studio_sessions RENAME TO test_migration_collision",
      );
      await migrateStudio(db.pool);
      expect(
        (
          await db.pool.query(
            "SELECT max(version)::int AS version FROM handovr_m1.migrations",
          )
        ).rows,
      ).toEqual([{ version: 7 }]);
    } finally {
      await db.close();
    }
  }, 15000);

  it("authenticates with a runtime role that cannot write the credentials or migration ledger", async () => {
    const db = await scratchStudioDatabase();
    const role = "studio_runtime_" + randomUUID().replaceAll("-", "");
    let app: FastifyInstance | undefined;
    let runtime: ReturnType<typeof openVoicePool> | undefined;
    let roleCreated = false;
    try {
      await migrateStudio(db.pool);
      const credentials = {
        username: "limited-manager",
        password: randomUUID(),
      };
      await provisionManager(
        db.pool,
        credentials.username,
        credentials.password,
      );
      await db.pool.query("CREATE ROLE " + role + " LOGIN");
      roleCreated = true;
      await db.pool.query(`
        GRANT USAGE ON SCHEMA handovr_m1 TO ${role};
        GRANT SELECT ON handovr_m1.migrations,handovr_m1.studio_credentials TO ${role};
        GRANT SELECT,INSERT,DELETE ON handovr_m1.studio_sessions TO ${role};
        GRANT SELECT,INSERT,UPDATE,DELETE ON handovr_m1.studio_login_limits TO ${role}
      `);
      const url = new URL(db.url);
      url.username = role;
      runtime = openVoicePool(url.toString());
      app = await buildApp({
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        studio: {
          STUDIO_ORIGIN: studioOrigin,
          DATABASE_URL: url.toString(),
          INVITATION_TTL_SECONDS: 600,
        },
      });
      const session = await login(app, credentials);
      expect(
        (
          await app.inject({
            url: "/api/auth/session",
            headers: { cookie: session.cookie },
          })
        ).statusCode,
      ).toBe(200);
      await expect(
        runtime.query(
          "UPDATE handovr_m1.studio_credentials SET username='unauthorized'",
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        runtime.query("UPDATE handovr_m1.migrations SET version=19"),
      ).rejects.toMatchObject({ code: "42501" });
    } finally {
      await app?.close();
      await runtime?.end();
      if (roleCreated) {
        await db.pool.query("DROP OWNED BY " + role);
        await db.pool.query("DROP ROLE " + role);
      }
      await db.close();
    }
  }, 15000);

  it.each([0, 1, 2, 5, 6])(
    "upgrades accepted migration %i and preserves prior data",
    async (version) => {
      const db = await scratchStudioDatabase();
      try {
        if (version === 1)
          await db.pool.query(
            await readFile(
              new URL("../migrations/001_voice.sql", import.meta.url),
              "utf8",
            ),
          );
        if (version === 2) await migrateVoice(db.pool);
        if (version === 5) {
          const names = [
            "003_discovery.sql",
            "004_generation_handoff.sql",
            "005_discovery_recovery_and_generation_consistency.sql",
          ];
          await migrateVoice(db.pool);
          for (const [index, name] of names.entries()) {
            await db.pool.query(
              await readFile(
                new URL("../migrations/" + name, import.meta.url),
                "utf8",
              ),
            );
            await db.pool.query(
              "INSERT INTO handovr_m1.migrations VALUES ($1)",
              [index + 3],
            );
          }
        }
        if (version === 6) await migrateDatabase(db.pool);
        if (version)
          await db.pool.query(
            "INSERT INTO handovr_m1.projects (id,name) VALUES ('project:legacy','Legacy')",
          );
        await Promise.all([migrateStudio(db.pool), migrateStudio(db.pool)]);
        await migrateStudio(db.pool);
        expect(
          (
            await db.pool.query(
              "SELECT version FROM handovr_m1.migrations ORDER BY version",
            )
          ).rows.map((item) => item.version),
        ).toEqual([1, 2, 3, 4, 5, 6, 7]);
        if (version)
          expect(
            (
              await db.pool.query(
                "SELECT name FROM handovr_m1.projects WHERE id='project:legacy'",
              )
            ).rows,
          ).toEqual([{ name: "Legacy" }]);
      } finally {
        await db.close();
      }
    },
    15000,
  );
});
