import { randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { type z } from "zod";
import {
  interviewSchema,
  type studioCreateInterviewSchema,
} from "@handovr/contracts";
import { databaseBudget } from "../discovery/records.js";
import { canonicalInterview } from "../voice/store.js";
import { invitationMaterial } from "../voice/invitation.js";
import { transaction } from "../voice/postgres.js";
import {
  effectiveSessionSeconds,
  type VoiceSettings,
} from "../voice/settings.js";
import { projectAccess, scopedRequestId, touchProject } from "./projects.js";
import {
  interviewQuery,
  interviewView,
  type StudioInterviewRow,
} from "./interviews.js";
import { StudioError } from "./http.js";

export const runtimeDuration = (voice: VoiceSettings) =>
  Math.floor(effectiveSessionSeconds(voice, 1800, 1800));

export async function createInterview(
  pool: Pool,
  userId: string,
  projectId: string,
  input: z.output<typeof studioCreateInterviewSchema>,
  voice: VoiceSettings,
) {
  const max = runtimeDuration(voice);
  if (input.durationSeconds > max)
    throw new StudioError("invalid_input", ["durationSeconds"]);
  const id = scopedRequestId("interview", projectId, input.requestId);
  return transaction(
    pool,
    async (client) => {
      await projectAccess(client, userId, projectId, true);
      const participant = await client.query(
        "SELECT 1 FROM handovr_m1.participants WHERE project_id=$1 AND id=$2 AND display_name IS NOT NULL",
        [projectId, input.participantId],
      );
      if (!participant.rowCount) throw new StudioError("not_found");
      const at = new Date().toISOString();
      const invitationId = "invitation:" + randomUUID();
      const { invitation, revision, ...state } = interviewSchema.parse({
        id,
        projectId,
        participantId: input.participantId,
        revision: 0,
        status: "created",
        consentStatus: "pending",
        invitation: {
          id: invitationId,
          interviewId: id,
          participantId: input.participantId,
          expiresAt: at,
          isLocked: true,
          failedAttempts: 0,
        },
        defaultDurationSeconds: input.durationSeconds,
        maxDurationSeconds: input.durationSeconds,
        createdAt: at,
        updatedAt: at,
      });
      // The M1 schema requires invitation fields at creation. A locked, expired slot
      // has no usable code and is replaced only by explicit issuance.
      const created = await client.query(
        `INSERT INTO handovr_m1.interviews (project_id,id,participant_id,invitation_id,selector,verifier,
        expires_at,invitation_locked,state,revision,discovery_enabled)
      VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8,$9,$10) ON CONFLICT (project_id,id) DO NOTHING`,
        [
          projectId,
          id,
          input.participantId,
          invitationId,
          randomBytes(32),
          randomBytes(32),
          invitation.expiresAt,
          state,
          revision,
          voice.VOICE_DISCOVERY_MODE === "durable",
        ],
      );
      const { rows } = await client.query<StudioInterviewRow>(
        interviewQuery + " WHERE i.project_id=$1 AND i.id=$2",
        [projectId, id],
      );
      const row = rows[0];
      if (
        !row ||
        row.participant_id !== input.participantId ||
        row.state.defaultDurationSeconds !== input.durationSeconds
      )
        throw new StudioError("duplicate");
      if (created.rowCount) await touchProject(client, projectId);
      return interviewView(row, max);
    },
    databaseBudget(),
  );
}

function selectorCollision(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505" &&
    "constraint" in error &&
    error.constraint === "interviews_selector_key"
  );
}

export async function issueInvitation(
  pool: Pool,
  scope: { projectId: string; interviewId: string },
  userId: string,
  expectedRevision: number,
  voice: VoiceSettings,
  ttlSeconds: number,
) {
  const maxDuration = runtimeDuration(voice);
  for (let retry = 0; retry < 5; retry++) {
    const material = invitationMaterial(
      voice.INVITATION_VERIFIER_SECRET,
      "invitation:" + randomUUID(),
    );
    try {
      const issued = await transaction(
        pool,
        async (client) => {
          await projectAccess(client, userId, scope.projectId, true);
          const { rows } = await client.query<
            StudioInterviewRow & { selector: Buffer }
          >(
            interviewQuery +
              " WHERE i.project_id=$1 AND i.id=$2 FOR UPDATE OF i",
            [scope.projectId, scope.interviewId],
          );
          const row = rows[0];
          if (!row) throw new StudioError("not_found");
          if (row.revision !== expectedRevision)
            throw new StudioError("revision_conflict");
          if (row.call_sid) throw new StudioError("invitation_consumed");
          if (
            row.state.status !== "created" ||
            row.state.consentStatus !== "pending"
          )
            throw new StudioError("invalid_state");
          if (row.selector.equals(material.selector)) return;
          const interview = canonicalInterview(row);
          const updatedAt = row.database_now.toISOString();
          const expiresAt = new Date(
            row.database_now.getTime() + ttlSeconds * 1000,
          ).toISOString();
          await client.query(
            `UPDATE handovr_m1.interviews SET invitation_id=$3, selector=$4, verifier=$5, expires_at=$6,
            studio_invitation_issued_at=$7, invitation_locked=false, failed_attempts=0,
            state=state || $8::jsonb, revision=revision+1
          WHERE project_id=$1 AND id=$2`,
            [
              scope.projectId,
              scope.interviewId,
              material.invitationId,
              material.selector,
              material.verifier,
              expiresAt,
              updatedAt,
              { updatedAt },
            ],
          );
          await touchProject(client, scope.projectId);
          return {
            interviewId: scope.interviewId,
            code: material.code,
            expiresAt,
            phone: voice.TWILIO_PHONE_NUMBER,
            durationSeconds: Math.min(
              maxDuration,
              interview.defaultDurationSeconds,
            ),
          };
        },
        databaseBudget(),
      );
      if (issued) return issued;
    } catch (error) {
      if (!selectorCollision(error)) throw error;
    }
  }
  throw new StudioError("persistence_failure");
}
