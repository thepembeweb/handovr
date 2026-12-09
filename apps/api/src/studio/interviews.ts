import type { Pool } from "pg";
import { type z } from "zod";
import {
  studioInterviewSchema,
  type studioPageSchema,
  type StudioInterview,
} from "@handovr/contracts";
import { canonicalInterview, type InterviewRow } from "../voice/store.js";
import {
  databaseBudget,
  scopeValues,
  type Scope,
} from "../discovery/records.js";
import { transaction, type VoiceTransaction } from "../voice/postgres.js";
import { StudioError } from "./http.js";

export type StudioInterviewRow = InterviewRow & {
  call_sid: string | null;
  studio_invitation_issued_at: Date | null;
  participant_name: string | null;
  review_revision: number;
  coverage: number | null;
  generation: unknown;
  closed_at: string | null;
  database_now: Date;
};

export const generationFields = `jsonb_strip_nulls(jsonb_build_object(
  'id',j.id,'status',j.status,'attempt',j.attempt,'availableAt',j.available_at,
  'updatedAt',j.updated_at,'discoveryRevision',j.source_revision,'reviewRevision',j.source_review_revision,
  'publication',CASE WHEN j.status='succeeded' THEN 'committed' ELSE a.trace->>'publication' END
)) || jsonb_build_object('failure',j.failure)`;

export const interviewQuery = `
  SELECT i.*, c.closed_at::text AS closed_at, clock_timestamp() AS database_now, p.display_name AS participant_name,
    (d.payload->>'coverageScore')::double precision AS coverage,
    CASE WHEN j.id IS NULL THEN NULL ELSE (${generationFields}) END AS generation
  FROM handovr_m1.interviews i
  JOIN handovr_m1.participants p ON p.project_id=i.project_id AND p.id=i.participant_id
  LEFT JOIN handovr_m1.calls c ON c.sid=i.call_sid
  LEFT JOIN handovr_m1.discovery_states d ON d.project_id=i.project_id AND d.interview_id=i.id
    AND i.withdrawn_at IS NULL AND i.state->>'consentStatus'='granted'
  LEFT JOIN LATERAL (
    SELECT * FROM handovr_m1.generation_jobs
    WHERE project_id=i.project_id AND interview_id=i.id AND i.withdrawn_at IS NULL AND i.state->>'consentStatus'='granted'
    ORDER BY source_review_revision DESC,source_revision DESC,created_at DESC,id DESC LIMIT 1
  ) j ON true
  LEFT JOIN handovr_m1.generation_job_attempts a ON a.project_id=j.project_id AND a.interview_id=j.interview_id
    AND a.job_id=j.id AND a.attempt=j.attempt`;

export function sourceAvailable(row: StudioInterviewRow) {
  return (
    row.state.consentStatus === "granted" &&
    row.withdrawn_at === null &&
    row.state.consentRecord?.scopeAccepted === true &&
    Boolean(row.session_sid && row.state.startedAt && row.live_until)
  );
}
export function requireSource(row: StudioInterviewRow) {
  if (row.withdrawn_at || row.state.consentStatus === "withdrawn")
    throw new StudioError("consent_withdrawn");
  if (!sourceAvailable(row)) throw new StudioError("consent_required");
}
export function interviewView(
  row: StudioInterviewRow,
  maxDuration: number,
): StudioInterview {
  const interview = canonicalInterview(row);
  const neverIssued =
    !row.studio_invitation_issued_at &&
    row.invitation_locked &&
    row.failed_attempts === 0 &&
    !row.call_sid;
  const invitationStatus = row.call_sid
    ? "consumed"
    : neverIssued
      ? "not_issued"
      : row.invitation_locked
        ? "locked"
        : row.expires_at <= row.database_now
          ? "expired"
          : "ready";
  return studioInterviewSchema.parse({
    id: interview.id,
    projectId: interview.projectId,
    participantId: interview.participantId,
    participantName: row.participant_name,
    status: interview.status,
    consentStatus: interview.consentStatus,
    disclosureVersion:
      interview.consentDisclosureVersion ??
      row.consent_decision_version ??
      undefined,
    consentRecord: interview.consentRecord,
    withdrawnAt: row.withdrawn_at?.toISOString(),
    sourceAvailable: sourceAvailable(row),
    startedAt: interview.startedAt,
    endedAt: interview.endedAt,
    terminationReason: interview.terminationReason,
    invitationStatus,
    invitationExpiresAt: neverIssued
      ? undefined
      : interview.invitation.expiresAt,
    durationSeconds: maxDuration
      ? Math.min(interview.defaultDurationSeconds, maxDuration)
      : interview.defaultDurationSeconds,
    revision: interview.revision,
    reviewRevision: row.review_revision,
    createdAt: interview.createdAt,
    updatedAt: interview.updatedAt,
    coverage: row.coverage,
    generation: row.generation,
  });
}

export async function scopedInterview(
  client: VoiceTransaction,
  userId: string,
  interviewId: string,
  lock = false,
) {
  const { rows } = await client.query<StudioInterviewRow>(
    interviewQuery +
      " JOIN handovr_m1.projects owner ON owner.id=i.project_id WHERE i.id=$1 AND owner.creator_id=$2" +
      (lock ? " FOR SHARE OF i" : ""),
    [interviewId, userId],
  );
  if (rows.length !== 1 || !rows[0]) throw new StudioError("not_found");
  return rows[0];
}

export const interviewScope = (row: StudioInterviewRow): Scope => ({
  projectId: row.project_id,
  interviewId: row.id,
});

export async function withInterview<T>(
  pool: Pool,
  userId: string,
  interviewId: string,
  work: (client: VoiceTransaction, row: StudioInterviewRow) => Promise<T>,
  evidence = false,
) {
  return transaction(
    pool,
    async (client) => {
      const row = await scopedInterview(client, userId, interviewId, evidence);
      if (evidence) requireSource(row);
      return work(client, row);
    },
    databaseBudget(),
  );
}

export async function scopedResource(
  pool: Pool,
  userId: string,
  kind: "claims" | "artifacts",
  id: string,
) {
  return transaction(
    pool,
    async (client) => {
      const { rows } = await client.query<{
        project_id: string;
        interview_id: string;
      }>(
        `SELECT r.project_id,r.interview_id FROM handovr_m1.${kind} r JOIN handovr_m1.projects p
       ON p.id=r.project_id WHERE r.id=$1 AND p.creator_id=$2 LIMIT 2`,
        [id, userId],
      );
      if (rows.length !== 1 || !rows[0]) throw new StudioError("not_found");
      return {
        projectId: rows[0].project_id,
        interviewId: rows[0].interview_id,
      };
    },
    databaseBudget(),
  );
}

export async function listInterviews(
  pool: Pool,
  userId: string,
  page: z.output<typeof studioPageSchema>,
  maxDuration: number,
) {
  return transaction(
    pool,
    async (client) => {
      const { rows } = await client.query<StudioInterviewRow>(
        interviewQuery +
          ` JOIN handovr_m1.projects owner ON owner.id=i.project_id
       WHERE owner.creator_id=$1 AND ($2::text IS NULL OR i.id>$2) ORDER BY i.id LIMIT $3`,
        [userId, page.after ?? null, page.limit + 1],
      );
      return {
        items: rows
          .slice(0, page.limit)
          .map((row) => interviewView(row, maxDuration)),
        after:
          rows.length > page.limit ? (rows[page.limit - 1]?.id ?? null) : null,
      };
    },
    databaseBudget(),
  );
}

export async function readGenerationList(
  client: VoiceTransaction,
  scope: Scope,
) {
  const { rows } = await client.query<{ view: unknown }>(
    `SELECT ${generationFields} AS view FROM handovr_m1.generation_jobs j
     LEFT JOIN handovr_m1.generation_job_attempts a ON a.project_id=j.project_id
     AND a.interview_id=j.interview_id AND a.job_id=j.id AND a.attempt=j.attempt
     WHERE j.project_id=$1 AND j.interview_id=$2 ORDER BY j.created_at DESC,j.id DESC LIMIT 20`,
    scopeValues(scope),
  );
  return rows.map(({ view }) => view);
}
