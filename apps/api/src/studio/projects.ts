import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { type z } from "zod";
import {
  participantSchema,
  studioProjectSchema,
  type StudioInterview,
  type studioAddParticipantSchema,
  type studioCreateProjectSchema,
  type studioPageSchema,
} from "@handovr/contracts";
import { databaseBudget, insertProject } from "../discovery/records.js";
import { transaction, type VoiceTransaction } from "../voice/postgres.js";
import {
  interviewQuery,
  interviewView,
  type StudioInterviewRow,
} from "./interviews.js";
import { StudioError } from "./http.js";

type Page = z.output<typeof studioPageSchema>;
type ProjectRow = {
  id: string;
  name: string;
  objective: unknown;
  status: string;
  creator_id: string;
  created_at: Date;
  updated_at: Date;
  revision: number;
  needs_review?: boolean;
};
const columns =
  "p.id, p.name, p.objective, p.status, p.creator_id, p.created_at, p.updated_at, p.revision";
function projectView(row: ProjectRow) {
  return studioProjectSchema.parse({
    ...row,
    creatorId: row.creator_id,
    discoveryProfileId: "business-process-v1",
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  });
}

export const scopedRequestId = (
  kind: string,
  scope: string,
  requestId: string,
) =>
  kind +
  ":" +
  createHash("sha256")
    .update(JSON.stringify([scope, requestId]))
    .digest("hex");
export function idPage<T extends { id: string }>(rows: T[], limit: number) {
  return {
    items: rows.slice(0, limit),
    after: rows.length > limit ? (rows[limit - 1]?.id ?? null) : null,
  };
}

export async function projectAccess(
  client: VoiceTransaction,
  userId: string,
  projectId: string,
  locking = false,
) {
  const { rows } = await client.query<ProjectRow>(
    "SELECT " +
      columns +
      " FROM handovr_m1.projects p WHERE p.creator_id=$1 AND p.id=$2" +
      (locking ? " FOR UPDATE" : ""),
    [userId, projectId],
  );
  const row = rows[0];
  if (!row) throw new StudioError("not_found");
  return projectView(row);
}

export async function listProjects(
  pool: Pool,
  userId: string,
  page: Page,
  maxDuration: number,
) {
  return transaction(
    pool,
    async (client) => {
      const { rows } = await client.query<ProjectRow>(
        `SELECT ${columns}, EXISTS(
        SELECT 1 FROM handovr_m1.artifacts a JOIN handovr_m1.interviews i
        ON i.project_id=a.project_id AND i.id=a.interview_id
        WHERE a.project_id=p.id AND a.status='draft' AND i.withdrawn_at IS NULL
        AND i.state->>'consentStatus'='granted'
      ) AS needs_review FROM handovr_m1.projects p
      WHERE p.creator_id=$1 AND ($2::text IS NULL OR p.id>$2)
      ORDER BY p.id LIMIT $3`,
        [userId, page.after ?? null, page.limit + 1],
      );
      const projects = idPage(rows, page.limit);
      const latest = await client.query<StudioInterviewRow>(
        `${interviewQuery} WHERE (i.project_id,i.id) IN (
        SELECT DISTINCT ON (project_id) project_id,id FROM handovr_m1.interviews
        WHERE project_id=ANY($1::text[]) ORDER BY project_id, (state->>'updatedAt') DESC, id DESC
      )`,
        [projects.items.map(({ id }) => id)],
      );
      const byProject = new Map<string, StudioInterview>(
        latest.rows.map((row) => [
          row.project_id,
          interviewView(row, maxDuration),
        ]),
      );
      return {
        items: projects.items.map((row) => ({
          ...projectView(row),
          latestInterview: byProject.get(row.id) ?? null,
          needsReview: row.needs_review === true,
        })),
        after: projects.after,
      };
    },
    databaseBudget(),
  );
}

export async function createProject(
  pool: Pool,
  userId: string,
  data: z.output<typeof studioCreateProjectSchema>,
) {
  const id = scopedRequestId("project", userId, data.requestId);
  return transaction(
    pool,
    async (client) => {
      // Serialize simultaneous submissions of the same operation key.
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [id]);
      const { rows } = await client.query<ProjectRow>(
        "SELECT " +
          columns +
          " FROM handovr_m1.projects p WHERE p.id=$1 AND p.creator_id=$2",
        [id, userId],
      );
      if (rows[0]) {
        const project = projectView(rows[0]);
        if (
          project.name !== data.name ||
          project.objective.statement !== data.objective
        )
          throw new StudioError("duplicate");
        return project;
      }
      const at = new Date().toISOString();
      const project = studioProjectSchema.parse({
        id,
        name: data.name,
        objective: { statement: data.objective },
        creatorId: userId,
        discoveryProfileId: data.discoveryProfileId,
        status: "active",
        createdAt: at,
        updatedAt: at,
        revision: 0,
      });
      await insertProject(client, { ...project, participants: [] });
      return project;
    },
    databaseBudget(),
  );
}

type ParticipantRow = { id: string; display_name: string; created_at: Date };
function participantView(projectId: string, row: ParticipantRow) {
  return participantSchema.parse({
    id: row.id,
    projectId,
    displayName: row.display_name,
    createdAt: row.created_at.toISOString(),
    role: "invited_sme",
    accountRequired: false,
  });
}

export async function addParticipant(
  pool: Pool,
  userId: string,
  projectId: string,
  data: z.output<typeof studioAddParticipantSchema>,
) {
  const id = scopedRequestId("participant", projectId, data.requestId);
  return transaction(
    pool,
    async (client) => {
      await projectAccess(client, userId, projectId, true);
      const { rows } = await client.query<ParticipantRow>(
        `INSERT INTO handovr_m1.participants (project_id,id,display_name,created_at) VALUES ($1,$2,$3,clock_timestamp())
      ON CONFLICT DO NOTHING RETURNING id,display_name,created_at`,
        [projectId, id, data.displayName],
      );
      if (rows[0]) {
        await touchProject(client, projectId);
        return participantView(projectId, rows[0]);
      }
      const existing = (
        await client.query<ParticipantRow>(
          "SELECT id,display_name,created_at FROM handovr_m1.participants WHERE project_id=$1 AND id=$2",
          [projectId, id],
        )
      ).rows[0];
      if (!existing || existing.display_name !== data.displayName)
        throw new StudioError("duplicate");
      return participantView(projectId, existing);
    },
    databaseBudget(),
  );
}

export async function touchProject(
  client: VoiceTransaction,
  projectId: string,
) {
  await client.query(
    "UPDATE handovr_m1.projects SET updated_at=clock_timestamp(),revision=revision+1 WHERE id=$1",
    [projectId],
  );
}

export async function projectDetail(
  pool: Pool,
  userId: string,
  projectId: string,
  participants: Page,
  interviews: Page,
  maxDuration: number,
) {
  return transaction(
    pool,
    async (client) => {
      const project = await projectAccess(client, userId, projectId);
      const people = await client.query<ParticipantRow>(
        `SELECT id,display_name,created_at FROM handovr_m1.participants
      WHERE project_id=$1 AND display_name IS NOT NULL AND ($2::text IS NULL OR id>$2) ORDER BY id LIMIT $3`,
        [projectId, participants.after ?? null, participants.limit + 1],
      );
      const sessions = await client.query<StudioInterviewRow>(
        interviewQuery +
          " WHERE i.project_id=$1 AND ($2::text IS NULL OR i.id>$2) ORDER BY i.id LIMIT $3",
        [projectId, interviews.after ?? null, interviews.limit + 1],
      );
      return {
        project,
        participantPage: idPage(
          people.rows.map((row) => participantView(projectId, row)),
          participants.limit,
        ),
        interviewPage: idPage(
          sessions.rows.map((row) => interviewView(row, maxDuration)),
          interviews.limit,
        ),
        maxDurationSeconds: maxDuration,
      };
    },
    databaseBudget(),
  );
}

export async function dashboard(
  pool: Pool,
  userId: string,
  projectId?: string,
) {
  return transaction(
    pool,
    async (client) => {
      const { rows } = await client.query<{
        projects: number;
        awaiting: number;
        active: number;
        completed: number;
        review: number;
        gaps: number;
        published: number;
      }>(
        `WITH projects AS (SELECT id FROM handovr_m1.projects WHERE creator_id=$1 AND ($2::text IS NULL OR id=$2)),
      interviews AS (SELECT i.* FROM handovr_m1.interviews i JOIN projects p ON i.project_id=p.id),
      eligible AS (SELECT * FROM interviews WHERE withdrawn_at IS NULL AND state->>'consentStatus'='granted')
      SELECT (SELECT count(*)::int FROM projects) AS projects,
      count(*) FILTER (WHERE state->>'status' IN ('created','connecting','awaiting_consent'))::int AS awaiting,
      count(*) FILTER (WHERE state->>'status'='active')::int AS active,
      count(*) FILTER (WHERE state->>'status'='completed')::int AS completed,
      (SELECT count(DISTINCT (a.project_id,a.interview_id,a.kind))::int FROM handovr_m1.artifacts a
        JOIN eligible i ON i.project_id=a.project_id AND i.id=a.interview_id) AS published,
      (SELECT count(*)::int FROM handovr_m1.artifacts a JOIN eligible i ON i.project_id=a.project_id
        AND i.id=a.interview_id WHERE a.status='draft' AND NOT EXISTS (
          SELECT 1 FROM handovr_m1.artifacts newer WHERE newer.project_id=a.project_id AND newer.interview_id=a.interview_id
            AND newer.kind=a.kind AND newer.version>a.version)) AS review,
      (SELECT count(*)::int FROM handovr_m1.gaps g JOIN eligible i ON i.project_id=g.project_id
        AND i.id=g.interview_id WHERE g.payload->>'status'='open') AS gaps FROM interviews`,
        [userId, projectId ?? null],
      );
      const activity = await client.query<{
        project_id: string;
        name: string;
        interview_id: string | null;
        at: Date;
        label: string;
      }>(
        `WITH projects AS (SELECT id,name,created_at FROM handovr_m1.projects WHERE creator_id=$1 AND ($2::text IS NULL OR id=$2)),
      interviews AS (SELECT i.* FROM handovr_m1.interviews i JOIN projects p ON i.project_id=p.id),
      eligible AS (SELECT * FROM interviews WHERE withdrawn_at IS NULL AND state->>'consentStatus'='granted'),
      activity AS (
        SELECT id AS project_id,NULL::text AS interview_id,created_at AS at,'Project created' AS label FROM projects
        UNION ALL SELECT project_id,id,(state->>'createdAt')::timestamptz,'Interview created' FROM interviews
        UNION ALL SELECT project_id,id,studio_invitation_issued_at,'Invitation issued' FROM interviews WHERE studio_invitation_issued_at IS NOT NULL
        UNION ALL SELECT project_id,id,(state->>'endedAt')::timestamptz,'Interview ' || (state->>'status') FROM interviews WHERE state ? 'endedAt'
        UNION ALL SELECT j.project_id,j.interview_id,j.completed_at,'Artifacts generated' FROM handovr_m1.generation_jobs j
          JOIN eligible i ON i.project_id=j.project_id AND i.id=j.interview_id WHERE j.status='succeeded'
        UNION ALL SELECT r.project_id,r.interview_id,(r.audit->>'timestamp')::timestamptz,'Claim reviewed' FROM handovr_m1.claim_reviews r
          JOIN eligible i ON i.project_id=r.project_id AND i.id=r.interview_id
        UNION SELECT a.project_id,a.interview_id,(a.payload->'staleness'->>'detectedAt')::timestamptz,'Artifacts marked stale'
          FROM handovr_m1.artifacts a JOIN eligible i ON i.project_id=a.project_id AND i.id=a.interview_id
          WHERE a.status='stale' AND a.payload->'staleness' ? 'detectedAt'
        UNION ALL SELECT r.project_id,r.interview_id,r.authorized_at,'Regeneration authorized' FROM handovr_m1.generation_requirements r
          JOIN eligible i ON i.project_id=r.project_id AND i.id=r.interview_id WHERE r.authorized_at IS NOT NULL
      ) SELECT a.*,p.name FROM activity a JOIN projects p ON a.project_id=p.id
      ORDER BY at DESC, project_id, interview_id, label LIMIT 10`,
        [userId, projectId ?? null],
      );
      return {
        ...rows[0],
        activity: activity.rows.map((r) => ({
          projectId: r.project_id,
          projectName: r.name,
          interviewId: r.interview_id,
          at: r.at.toISOString(),
          label: r.label,
        })),
      };
    },
    databaseBudget(),
  );
}
