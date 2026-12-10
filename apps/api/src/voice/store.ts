import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { linkDecisionSpeech } from "../discovery/decisions.js";
import { z } from "zod";
import {
  consentRecordSchema,
  conversationTurnSchema,
  interviewSchema,
  invitationAdmissionInputSchema,
  persistFinalTurnInputSchema,
  projectSchema,
} from "@handovr/contracts";
import type { DiscoveryQuestion } from "@handovr/discovery/runtime";
import {
  cancelGenerationForWithdrawal,
  recordDiscoveryHandoff,
  type DiscoveryClosure,
} from "../discovery/handoff.js";
import {
  bindAnswer,
  markQuestionSubmitted,
  saveQuestion,
} from "../discovery/questions.js";
import { insertProject } from "../discovery/records.js";
import {
  assertInterviewDiscoveryAllowed,
  validateTerminalNotification,
  validateTransition,
} from "@handovr/discovery";
import {
  invitationMaterial,
  invitationSelector,
  matchesInvitation,
} from "./invitation.js";
import {
  transaction,
  VoiceCommitUnconfirmed,
  type VoiceTransaction,
} from "./postgres.js";
import type { VoiceDeadline } from "./deadline.js";
import {
  evidenceDrainMs,
  evidenceQueueLimit,
  matchesEvidence,
  type AcceptedEvidence,
} from "./evidence.js";
import { disclosureVersion } from "./settings.js";

type Interview = z.infer<typeof interviewSchema>;
type Terminal = "completed" | "cancelled" | "interrupted" | "failed";
type Termination = NonNullable<Interview["terminationReason"]>;
type CallRow = {
  sid: string;
  trace_id: string;
  step: string;
  last_step: string | null;
  attempts: number;
  closed: boolean;
  closed_at: Date | null;
  expired: boolean;
};
export type InterviewRow = {
  id: string;
  project_id: string;
  participant_id: string;
  invitation_id: string;
  expires_at: Date;
  failed_attempts: number;
  invitation_locked: boolean;
  discovery_enabled?: boolean;
  live_until: Date | null;
  session_sid: string | null;
  consent_step: string | null;
  consent_decision: "accept" | "decline" | null;
  consent_decision_version: string | null;
  withdrawn_at: Date | null;
  verifier: Buffer;
  revision: number;
  state: Omit<Interview, "invitation" | "revision">;
};

export type Session = {
  callSid: string;
  sessionSid: string;
  projectId: string;
  interviewId: string;
  traceId: string;
  revision: number;
  startedAt: number;
  liveUntil: number;
};

export class UnconfirmedSetup extends Error {
  constructor(readonly attempt: Session) {
    super("Activation commit unconfirmed");
  }
}
const setupCancelled = Symbol("activation cancelled before commit");

type Admission =
  | { kind: "consent" | "retry" | "initial"; step: string }
  | { kind: "denied" };
type Consent = { kind: "connect"; step: string } | { kind: "ended" };

function storedState(value: Interview) {
  const state: Partial<Interview> = { ...value };
  delete state.invitation;
  delete state.revision;
  return state;
}

export function canonicalInterview(row: InterviewRow): Interview {
  return interviewSchema.parse({
    ...row.state,
    revision: row.revision,
    invitation: {
      id: row.invitation_id,
      interviewId: row.id,
      participantId: row.participant_id,
      expiresAt: row.expires_at.toISOString(),
      failedAttempts: row.failed_attempts,
      isLocked: row.invitation_locked,
    },
  });
}

async function findCall(client: VoiceTransaction, sid: string) {
  const result = await client.query<CallRow>(
    `
    SELECT *, created_at < clock_timestamp() - interval '3 minutes' AS expired
    FROM handovr_m1.calls WHERE sid = $1 FOR UPDATE
  `,
    [sid],
  );
  return result.rows[0];
}

async function findInterview(client: VoiceTransaction, sid: string) {
  const result = await client.query<InterviewRow>(
    "SELECT * FROM handovr_m1.interviews WHERE call_sid = $1 FOR UPDATE",
    [sid],
  );
  return result.rows[0];
}

function ownsSession(row: InterviewRow, session: Session, traceId: string) {
  return (
    traceId === session.traceId &&
    row.project_id === session.projectId &&
    row.id === session.interviewId &&
    row.session_sid === session.sessionSid &&
    row.state.providerCall?.callId === session.callSid &&
    row.state.providerCall.sessionId === session.sessionSid
  );
}

async function closeCall(client: VoiceTransaction, sid: string) {
  await client.query(
    "UPDATE handovr_m1.calls SET closed = true, closed_at = clock_timestamp() WHERE sid = $1 AND NOT closed",
    [sid],
  );
}

const discardEvidence = Symbol("discard uncommitted evidence");

async function saveInterview(
  client: VoiceTransaction,
  row: InterviewRow,
  value: Interview,
) {
  const state = storedState(interviewSchema.parse(value));
  const result = await client.query(
    `
    UPDATE handovr_m1.interviews SET state = $1, revision = revision + 1
    WHERE project_id = $2 AND id = $3 AND revision = $4
  `,
    [state, row.project_id, row.id, row.revision],
  );
  if (result.rowCount !== 1)
    throw new Error("Voice interview revision conflict");
}

export class VoiceStore {
  constructor(
    private readonly pool: Pool,
    private readonly verifierSecret: string,
    private readonly maxAttempts: number,
    private readonly durableDiscovery = false,
  ) {}

  async createSyntheticInterview(
    ttlSeconds: number,
    defaultSeconds: number,
    maxSeconds: number,
  ) {
    for (let retry = 0; retry < 5; retry++) {
      const id = "interview:" + randomUUID();
      const projectId = "project:" + randomUUID();
      const participantId = "participant:" + randomUUID();
      const invitationId = "invitation:" + randomUUID();
      const { code, selector, verifier } = invitationMaterial(
        this.verifierSecret,
        invitationId,
      );
      const now = new Date();
      const expiresAt = new Date(
        now.getTime() + ttlSeconds * 1000,
      ).toISOString();
      const parsed = interviewSchema.parse({
        id,
        projectId,
        participantId,
        revision: 0,
        status: "created",
        consentStatus: "pending",
        invitation: {
          id: invitationId,
          interviewId: id,
          participantId,
          expiresAt,
          failedAttempts: 0,
          isLocked: false,
        },
        defaultDurationSeconds: defaultSeconds,
        maxDurationSeconds: maxSeconds,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      });
      const state = storedState(parsed);
      const saved = await transaction(this.pool, async (client) => {
        const slot = await client.query(
          "SELECT 1 FROM handovr_m1.interviews WHERE selector = $1",
          [selector],
        );
        if (slot.rowCount) return false;
        if (this.durableDiscovery) {
          await insertProject(
            client,
            projectSchema.parse({
              id: projectId,
              name: "Synthetic interview",
              objective: {
                statement:
                  "Document the process described by the synthetic participant.",
              },
              discoveryProfileId: "business-process-v1",
              status: "active",
              creatorId: "user:synthetic-operator",
              revision: 0,
              createdAt: now.toISOString(),
              updatedAt: now.toISOString(),
              participants: [
                {
                  id: participantId,
                  projectId,
                  displayName: "Synthetic participant",
                  role: "invited_sme",
                  accountRequired: false,
                  createdAt: now.toISOString(),
                },
              ],
            }),
          );
        } else {
          await client.query(
            "INSERT INTO handovr_m1.projects (id, name) VALUES ($1, 'Synthetic interview')",
            [projectId],
          );
          await client.query(
            "INSERT INTO handovr_m1.participants (project_id, id) VALUES ($1, $2)",
            [projectId, participantId],
          );
        }
        const inserted = await client.query(
          `
          INSERT INTO handovr_m1.interviews
            (project_id, id, participant_id, invitation_id, selector, verifier, expires_at, state)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (selector) DO NOTHING
        `,
          [
            projectId,
            id,
            participantId,
            invitationId,
            selector,
            verifier,
            expiresAt,
            state,
          ],
        );
        if (!inserted.rowCount) {
          await client.query(
            "DELETE FROM handovr_m1.participants WHERE project_id = $1",
            [projectId],
          );
          await client.query("DELETE FROM handovr_m1.projects WHERE id = $1", [
            projectId,
          ]);
        }
        return inserted.rowCount === 1;
      });
      if (saved) return { code, projectId, interviewId: id, expiresAt };
    }
    throw new Error("Could not allocate invitation");
  }

  async inbound(sid: string): Promise<Admission> {
    return transaction(this.pool, async (client) => {
      await client.query(
        "INSERT INTO handovr_m1.calls (sid, step, trace_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
        [sid, randomUUID(), randomUUID()],
      );
      const call = await findCall(client, sid);
      if (!call || call.closed || call.expired) return { kind: "denied" };
      const interview = await findInterview(client, sid);
      if (!interview) return { kind: "initial", step: call.step };
      if (
        interview.state.status === "awaiting_consent" &&
        interview.state.consentStatus === "pending"
      ) {
        return { kind: "consent", step: call.step };
      }
      return { kind: "denied" };
    });
  }

  async admit(sid: string, step: string, code: string): Promise<Admission> {
    return transaction(this.pool, async (client) => {
      const call = await findCall(client, sid);
      if (!call || call.closed || call.expired) return { kind: "denied" };
      const admitted = await findInterview(client, sid);
      if (admitted) {
        return admitted.state.status === "awaiting_consent" &&
          admitted.state.consentStatus === "pending" &&
          call.last_step === step
          ? { kind: "consent", step: call.step }
          : { kind: "denied" };
      }
      if (call.last_step === step) return { kind: "retry", step: call.step };
      if (call.step !== step || call.attempts >= this.maxAttempts)
        return { kind: "denied" };

      const at = new Date().toISOString();
      const {
        rows: [row],
      } = await client.query<InterviewRow>(
        `
        SELECT * FROM handovr_m1.interviews WHERE selector = $1 FOR UPDATE
      `,
        [invitationSelector(this.verifierSecret, code)],
      );
      const nextStep = randomUUID();
      let accepted = false;
      if (
        row &&
        /^[0-9]{12}$/.test(code) &&
        row.expires_at.getTime() > Date.parse(at) &&
        !row.invitation_locked &&
        row.failed_attempts < this.maxAttempts &&
        row.state.status === "created"
      ) {
        const attempt = invitationAdmissionInputSchema.parse({
          projectId: row.project_id,
          interviewId: row.id,
          invitationId: row.invitation_id,
          participantId: row.participant_id,
          providerCallId: sid,
          candidateCode: code,
          at,
          maxAttempts: this.maxAttempts,
        });
        accepted = matchesInvitation(
          this.verifierSecret,
          attempt.invitationId,
          attempt.candidateCode,
          row.verifier,
        );
        if (
          accepted &&
          validateTransition("created", "awaiting_consent").allowed
        ) {
          await client.query(
            "UPDATE handovr_m1.interviews SET call_sid = $1 WHERE project_id = $2 AND id = $3",
            [sid, row.project_id, row.id],
          );
          await saveInterview(client, row, {
            ...canonicalInterview(row),
            status: "awaiting_consent",
            consentDisclosureVersion: disclosureVersion,
            updatedAt: at,
            providerCall: { provider: "twilio", callId: sid },
          });
        } else {
          await client.query(
            `
            UPDATE handovr_m1.interviews SET failed_attempts = failed_attempts + 1,
              invitation_locked = failed_attempts + 1 >= $1, revision = revision + 1
            WHERE project_id = $2 AND id = $3
          `,
            [this.maxAttempts, row.project_id, row.id],
          );
        }
      }
      const attempts = call.attempts + Number(!accepted);
      const locked = !accepted && attempts >= this.maxAttempts;
      await client.query(
        `
        UPDATE handovr_m1.calls SET step = $2, last_step = $3, attempts = $4, closed = $5
        WHERE sid = $1
      `,
        [sid, nextStep, step, attempts, locked],
      );
      if (locked) return { kind: "denied" };
      return { kind: accepted ? "consent" : "retry", step: nextStep };
    });
  }

  async consent(sid: string, step: string, accept: boolean): Promise<Consent> {
    return transaction(this.pool, async (client) => {
      const call = await findCall(client, sid);
      const row =
        call && !call.closed && !call.expired && call.step === step
          ? await findInterview(client, sid)
          : undefined;
      if (!row || row.state.status !== "awaiting_consent")
        return { kind: "ended" };
      const value = canonicalInterview(row);
      if (value.consentStatus === "granted") {
        const matchesGrant =
          row.consent_step === step &&
          row.consent_decision === "accept" &&
          row.consent_decision_version ===
            value.consentRecord?.disclosureVersion;
        if (!matchesGrant) return { kind: "ended" };
        if (accept) return { kind: "connect", step };
        if (validateTransition(value.status, "cancelled").allowed) {
          const at = new Date().toISOString();
          await saveInterview(client, row, {
            ...value,
            status: "cancelled",
            terminationReason: "cancelled",
            endedAt: at,
            updatedAt: at,
          });
          await closeCall(client, sid);
        }
        return { kind: "ended" };
      }
      if (value.consentStatus !== "pending" || row.consent_decision)
        return { kind: "ended" };
      const at = new Date().toISOString();
      await client.query(
        "UPDATE handovr_m1.interviews SET consent_step = $2, consent_decision = $3, consent_decision_version = $4 WHERE call_sid = $1",
        [sid, step, accept ? "accept" : "decline", disclosureVersion],
      );
      if (!accept) {
        if (!validateTransition(value.status, "cancelled").allowed)
          return { kind: "ended" };
        await saveInterview(client, row, {
          ...value,
          status: "cancelled",
          consentStatus: "declined",
          endedAt: at,
          updatedAt: at,
          terminationReason: "consent_declined",
        });
        await closeCall(client, sid);
        return { kind: "ended" };
      }
      const consentRecord = consentRecordSchema.parse({
        participantId: value.participantId,
        interviewId: value.id,
        consentedAt: at,
        scopeAccepted: true,
        disclosureVersion,
        revision: 0,
      });
      await saveInterview(client, row, {
        ...value,
        consentStatus: "granted",
        consentRecord,
        updatedAt: at,
      });
      return { kind: "connect", step };
    });
  }

  async start(
    sid: string,
    relaySid: string,
    step: string,
    availableSeconds: (requested: number, maximum: number) => number,
    control?: { canActivate: () => boolean; deadline: VoiceDeadline },
  ): Promise<Session | undefined> {
    if (control && !control.canActivate()) return;
    let attempt: Session | undefined;
    try {
      return await transaction(
        this.pool,
        async (client) => {
          if (control && !control.canActivate()) return;
          const call = await findCall(client, sid);
          if (!call || call.closed || call.expired || call.step !== step)
            return;
          const row = await findInterview(client, sid);
          if (!row || row.live_until) return;
          const value = canonicalInterview(row);
          if (
            !validateTransition(
              value.status,
              "active",
              value.consentStatus === "granted",
            ).allowed
          )
            return;
          await client.query(
            "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
            [relaySid],
          );
          if (control && !control.canActivate()) return;
          const now = Date.now();
          const liveUntil =
            now +
            Math.floor(
              availableSeconds(
                value.defaultDurationSeconds,
                value.maxDurationSeconds,
              ) * 1000,
            );
          if (liveUntil <= now) return;
          const at = new Date(now).toISOString();
          const active: Interview = {
            ...value,
            status: "active",
            startedAt: at,
            updatedAt: at,
            providerCall: {
              provider: "twilio",
              callId: sid,
              sessionId: relaySid,
            },
          };
          assertInterviewDiscoveryAllowed(active);
          const claimed = await client.query(
            `
          UPDATE handovr_m1.interviews SET session_sid = $1, live_until = $2
          WHERE project_id = $3 AND id = $4
          AND NOT EXISTS (SELECT 1 FROM handovr_m1.interviews WHERE session_sid = $1)
        `,
            [relaySid, new Date(liveUntil), row.project_id, row.id],
          );
          if (!claimed.rowCount) return;
          if (this.durableDiscovery) {
            const enabled = await client.query(
              `UPDATE handovr_m1.interviews i SET discovery_enabled = true
                FROM handovr_m1.projects p WHERE i.project_id = $1 AND i.id = $2
                  AND p.id = i.project_id AND p.objective IS NOT NULL`,
              [row.project_id, row.id],
            );
            if (!enabled.rowCount) throw setupCancelled;
          }
          await saveInterview(client, row, active);
          const traceId = randomUUID();
          // This trace identifies the actual activation attempt, including when its COMMIT receipt is lost.
          await client.query(
            "UPDATE handovr_m1.calls SET trace_id = $2 WHERE sid = $1",
            [sid, traceId],
          );
          if (control && !control.canActivate()) throw setupCancelled;
          attempt = {
            callSid: sid,
            sessionSid: relaySid,
            projectId: value.projectId,
            interviewId: value.id,
            traceId,
            revision: row.revision + 1,
            startedAt: now,
            liveUntil,
          };
          return attempt;
        },
        control?.deadline,
      );
    } catch (error) {
      if (error === setupCancelled) return;
      if (attempt && error instanceof VoiceCommitUnconfirmed)
        throw new UnconfirmedSetup(attempt);
      throw error;
    }
  }

  private async withLive<T>(
    session: Session,
    work: (client: VoiceTransaction, interview: Interview) => Promise<T>,
    deadline?: VoiceDeadline,
  ) {
    return transaction(
      this.pool,
      async (client) => {
        const call = await findCall(client, session.callSid);
        if (!call || call.closed) return;
        const row = await findInterview(client, session.callSid);
        if (
          !row ||
          !row.live_until ||
          row.live_until.getTime() <= Date.now() ||
          row.revision !== session.revision ||
          !ownsSession(row, session, call.trace_id)
        )
          return;
        const value = canonicalInterview(row);
        assertInterviewDiscoveryAllowed(value);
        return work(client, value);
      },
      deadline,
    );
  }

  async persistTurn(
    session: Session,
    eventId: string,
    role: "user" | "assistant",
    text: string,
    at: string,
    deadline?: VoiceDeadline,
    question?: DiscoveryQuestion,
    decisionKey?: string,
  ) {
    return this.withLive(
      session,
      async (client, interview) => {
        const consent = assertInterviewDiscoveryAllowed(interview);
        if (Date.parse(at) < Date.parse(consent.consentedAt)) return false;
        const previous = await client.query<{ sequence: number }>(
          `
        SELECT coalesce(max(sequence), 0) AS sequence FROM handovr_m1.turns
        WHERE project_id = $1 AND interview_id = $2
      `,
          [session.projectId, session.interviewId],
        );
        const turn = conversationTurnSchema.parse({
          id: "turn:" + randomUUID(),
          projectId: interview.projectId,
          interviewId: interview.id,
          sequence: (previous.rows[0]?.sequence ?? 0) + 1,
          role,
          text,
          timestamp: at,
          finalTranscript: role === "user",
          deliveryStatus: role === "assistant" ? "generated" : undefined,
        });
        if (role === "user")
          persistFinalTurnInputSchema.parse({
            projectId: interview.projectId,
            interviewId: interview.id,
            turn,
            idempotencyKey: eventId,
            expectedInterviewRevision: interview.revision,
          });
        const inserted = await client.query(
          `
        INSERT INTO handovr_m1.turns
          (project_id, interview_id, session_sid, turn_id, event_id, sequence, role, body, recorded_at, delivery)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        ON CONFLICT (session_sid, event_id) DO NOTHING
      `,
          [
            turn.projectId,
            turn.interviewId,
            session.sessionSid,
            turn.id,
            eventId,
            turn.sequence,
            role,
            text,
            at,
            turn.deliveryStatus ?? null,
          ],
        );
        if (
          inserted.rowCount === 1 &&
          role === "assistant" &&
          question &&
          this.durableDiscovery
        )
          await saveQuestion(client, session, turn.id, question);
        if (
          inserted.rowCount === 1 &&
          role === "assistant" &&
          this.durableDiscovery &&
          decisionKey
        )
          await linkDecisionSpeech(client, session, decisionKey, turn.id);
        return inserted.rowCount === 1;
      },
      deadline,
    );
  }

  async persistAcceptedEvidence(
    session: Session,
    receipts: readonly AcceptedEvidence[],
    mayCommit: () => boolean,
    budget?: VoiceDeadline,
    precedingAssistantEventId?: string,
  ): Promise<string[]> {
    if (
      !receipts.length ||
      receipts.length > evidenceQueueLimit ||
      receipts.some((receipt) => !matchesEvidence(receipt, session))
    )
      return [];
    try {
      return await transaction(
        this.pool,
        async (client) => {
          const call = await findCall(client, session.callSid);
          const row = call && (await findInterview(client, session.callSid));
          if (
            !call ||
            !row ||
            !ownsSession(row, session, call.trace_id) ||
            !row.live_until ||
            !mayCommit()
          )
            return [];
          const value = canonicalInterview(row);
          if (
            value.consentStatus !== "granted" ||
            !value.consentRecord ||
            !value.startedAt
          )
            return [];
          if (call.closed) {
            if (!call.closed_at || !value.endedAt || value.status === "active")
              return [];
          } else if (
            value.status !== "active" ||
            row.revision !== session.revision
          ) {
            return [];
          }
          const deadline = Math.min(
            row.live_until.getTime(),
            call.closed_at?.getTime() ?? Infinity,
          );
          const lastWrite = deadline + evidenceDrainMs;
          if (Date.now() >= lastWrite) return [];
          const eligibleAfter = Math.max(
            Date.parse(value.consentRecord.consentedAt),
            Date.parse(value.startedAt),
          );
          const eligible = [
            ...new Map(
              receipts.map((receipt) => [receipt.eventId, receipt]),
            ).values(),
          ]
            .filter(
              (receipt) =>
                receipt.receivedAt >= eligibleAfter &&
                receipt.receivedAt < deadline,
            )
            .sort((left, right) => left.sequence - right.sequence);
          if (!eligible.length) return [];
          const candidates = eligible.map((receipt, index) => {
            const turn = persistFinalTurnInputSchema.parse({
              projectId: value.projectId,
              interviewId: value.id,
              expectedInterviewRevision: session.revision,
              idempotencyKey: receipt.eventId,
              turn: {
                id: "turn:" + randomUUID(),
                projectId: value.projectId,
                interviewId: value.id,
                sequence: index + 1,
                role: "user",
                finalTranscript: true,
                text: receipt.text,
                timestamp: new Date(receipt.receivedAt).toISOString(),
              },
            }).turn;
            return {
              id: turn.id,
              event_id: receipt.eventId,
              body: turn.text,
              at: turn.timestamp,
              ordering: receipt.sequence,
            };
          });
          const inserted = await client.query<{ event_id: string }>(
            `
          WITH new_turns AS (
            SELECT input.*
            FROM jsonb_to_recordset($4::jsonb)
              AS input(id text, event_id text, body text, at timestamptz, ordering integer)
            WHERE NOT EXISTS (
              SELECT 1 FROM handovr_m1.turns existing
              WHERE existing.session_sid = $3 AND existing.event_id = input.event_id
            )
          ), position AS (
            SELECT coalesce(max(sequence), 0) AS last
            FROM handovr_m1.turns WHERE project_id = $1 AND interview_id = $2
          )
          INSERT INTO handovr_m1.turns
            (project_id, interview_id, session_sid, turn_id, event_id, sequence, role, body, recorded_at)
          SELECT $1, $2, $3, id, event_id, position.last + row_number() OVER (ORDER BY ordering),
            'user', body, at
          FROM new_turns CROSS JOIN position
          ON CONFLICT (session_sid, event_id) DO NOTHING
          RETURNING event_id
          `,
            [
              session.projectId,
              session.interviewId,
              session.sessionSid,
              JSON.stringify(candidates),
            ],
          );
          if (row.discovery_enabled && inserted.rowCount) {
            const receipt = eligible[0];
            if (
              !call.closed &&
              eligible.length === 1 &&
              receipt &&
              precedingAssistantEventId
            )
              await bindAnswer(
                client,
                session,
                receipt,
                precedingAssistantEventId,
              );
            if (call.closed) await recordDiscoveryHandoff(client, session);
          }
          if (!mayCommit() || Date.now() >= lastWrite) throw discardEvidence;
          return inserted.rows.map(({ event_id }) => event_id);
        },
        budget,
      );
    } catch (error) {
      if (error === discardEvidence) return [];
      throw error;
    }
  }

  async isLive(session: Session, deadline?: VoiceDeadline) {
    const read = async (client: VoiceTransaction) => {
      const {
        rows: [row],
      } = await client.query<InterviewRow & { trace_id: string }>(
        `
        SELECT i.*, c.trace_id FROM handovr_m1.calls c
        JOIN handovr_m1.interviews i ON i.call_sid = c.sid
        WHERE c.sid = $1 AND NOT c.closed AND i.revision = $2
          AND i.live_until > clock_timestamp()
          AND i.state->>'status' = 'active' AND i.state->>'consentStatus' = 'granted'
        `,
        [session.callSid, session.revision],
      );
      if (!row || !ownsSession(row, session, row.trace_id)) return false;
      assertInterviewDiscoveryAllowed(canonicalInterview(row));
      return true;
    };
    return deadline ? transaction(this.pool, read, deadline) : read(this.pool);
  }

  async withdrawConsent(
    session: Session,
    sequence: number,
    deadline?: VoiceDeadline,
  ) {
    if (!Number.isSafeInteger(sequence) || sequence <= 0) return false;
    return transaction(
      this.pool,
      async (client) => {
        const call = await findCall(client, session.callSid);
        const row = call && (await findInterview(client, session.callSid));
        if (!call || !row || !ownsSession(row, session, call.trace_id))
          return false;
        const value = canonicalInterview(row);
        if (value.consentStatus === "withdrawn") return !!row.withdrawn_at;
        if (
          value.consentStatus !== "granted" ||
          !value.consentRecord ||
          (!call.closed && value.status !== "active") ||
          (call.closed && (!value.endedAt || value.status === "active"))
        )
          return false;
        const now = await client.query<{ at: Date }>(
          "SELECT clock_timestamp() AS at",
        );
        const at = now.rows[0]?.at.toISOString();
        if (!at) throw new Error("Missing withdrawal clock");
        await saveInterview(client, row, {
          ...value,
          consentStatus: "withdrawn",
          ...(call.closed
            ? {}
            : {
                status: "cancelled",
                terminationReason: "cancelled",
                endedAt: at,
              }),
          updatedAt: at,
        });
        await client.query(
          `
        UPDATE handovr_m1.interviews SET withdrawn_at = $2, withdrawal_event_id = $3,
          withdrawal_session_sid = $4, withdrawal_disclosure_version = $5 WHERE call_sid = $1
        `,
          [
            session.callSid,
            at,
            "withdrawal:" + session.sessionSid + "_" + sequence,
            session.sessionSid,
            value.consentRecord.disclosureVersion,
          ],
        );
        if (!call.closed) await closeCall(client, session.callSid);
        if (row.discovery_enabled) {
          await cancelGenerationForWithdrawal(client, session);
          await recordDiscoveryHandoff(client, session, {
            transportReason: "withdraw",
          });
        }
        return true;
      },
      deadline,
    );
  }

  async output(
    session: Session,
    eventId: string,
    send: () => boolean,
    deadline?: VoiceDeadline,
  ) {
    return this.withLive(
      session,
      async (client) => {
        const updated = await client.query(
          `
        UPDATE handovr_m1.turns SET delivery = 'pending' WHERE session_sid = $1
          AND event_id = $2 AND delivery = 'generated' AND interrupted_at IS NULL
      `,
          [session.sessionSid, eventId],
        );
        if (updated.rowCount !== 1) return false;
        const submittedAt = this.durableDiscovery
          ? new Date().toISOString()
          : undefined;
        if (send()) {
          if (submittedAt)
            await markQuestionSubmitted(client, session, eventId, submittedAt);
          return true;
        }
        await client.query(
          `
        UPDATE handovr_m1.turns SET delivery = 'failed' WHERE session_sid = $1 AND event_id = $2
      `,
          [session.sessionSid, eventId],
        );
        return false;
      },
      deadline,
    );
  }

  async interrupt(session: Session, eventId: string, deadline?: VoiceDeadline) {
    return this.withLive(
      session,
      async (client) => {
        await client.query(
          `
        UPDATE handovr_m1.turns SET interrupted_at = clock_timestamp()
        WHERE session_sid = $1 AND event_id = $2 AND role = 'assistant' AND interrupted_at IS NULL
      `,
          [session.sessionSid, eventId],
        );
      },
      deadline,
    );
  }

  async end(
    sid: string,
    status: Terminal,
    reason: Termination,
    session?: Session,
    callSeconds?: number,
    deadline?: VoiceDeadline,
    discoveryClosure?: DiscoveryClosure,
  ) {
    return transaction(
      this.pool,
      async (client) => {
        const call = await findCall(client, sid);
        if (!call) return false;
        const row = await findInterview(client, sid);
        if (session && (!row || !ownsSession(row, session, call.trace_id)))
          return false;
        if (callSeconds !== undefined) {
          await client.query(
            "UPDATE handovr_m1.calls SET call_seconds = coalesce(call_seconds, $2) WHERE sid = $1",
            [sid, callSeconds],
          );
        }
        if (call.closed) {
          if (row?.discovery_enabled && discoveryClosure && session)
            await recordDiscoveryHandoff(client, session, discoveryClosure);
          return true;
        }
        if (row) {
          const value = canonicalInterview(row);
          const next =
            status === "completed" && value.status !== "active"
              ? "interrupted"
              : status;
          if (
            validateTerminalNotification(value.status, next).action === "close"
          ) {
            const at = new Date().toISOString();
            await saveInterview(client, row, {
              ...value,
              status: next,
              endedAt: at,
              updatedAt: at,
              terminationReason: next !== status ? "interruption" : reason,
            });
          }
        }
        await closeCall(client, sid);
        if (row?.discovery_enabled)
          await recordDiscoveryHandoff(
            client,
            { projectId: row.project_id, interviewId: row.id },
            discoveryClosure ??
              (!session ? { transportReason: "provider_callback" } : undefined),
            session && row.revision === session.revision
              ? discoveryClosure?.callerStopEventId
              : undefined,
          );
        return true;
      },
      deadline,
    );
  }
}

export type VoiceRepository = Pick<
  VoiceStore,
  | "inbound"
  | "admit"
  | "consent"
  | "start"
  | "persistTurn"
  | "persistAcceptedEvidence"
  | "withdrawConsent"
  | "isLive"
  | "output"
  | "interrupt"
  | "end"
>;
