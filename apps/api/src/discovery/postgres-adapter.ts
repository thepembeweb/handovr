import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  turnChangesSchema,
  type OperationFailure,
  type TurnChanges,
} from "@handovr/contracts";
import {
  readValidatedTurnApplication,
  validateTurnApplicationPreconditions,
  type AuthoritativeTurnContext,
  type OperationResult,
  type ValidatedTurnApplication,
} from "@handovr/discovery";
import {
  discoveryTurnRequestSchema,
  type DiscoveryObservation,
  type DiscoveryOutcome,
  type DiscoveryRepositoryPort,
  type DiscoveryTurnRequest,
} from "@handovr/discovery/runtime";
import {
  VoiceCommitUnconfirmed,
  VoiceDatabaseDeadline,
  transaction,
  type VoiceTransaction,
} from "../voice/postgres.js";
import {
  canonicalInterview,
  type InterviewRow,
  type Session,
} from "../voice/store.js";
import {
  databaseBudget,
  initialDiscovery,
  readKnowledge,
  readProject,
  readSmeTurns,
  saveKnowledge,
  scopeValues,
  sessionValues,
} from "./records.js";

type Authority = {
  interview: ReturnType<typeof canonicalInterview>;
  liveUntil: Date;
  from: Date;
};

type Operation = {
  operation_key: string;
  turn_id: string;
  session_sid: string;
  interview_revision: number;
  token: string;
  lease_valid: boolean;
  invocation_started_at: Date | null;
  finished_at: Date | null;
  result: unknown;
};
type Reservation =
  | { kind: "acquired"; request: DiscoveryTurnRequest }
  | { kind: "committed"; result: TurnChanges }
  | { kind: "in_progress" | "unresolved" | "finished" };
type Reconciliation =
  | { kind: "committed"; result: TurnChanges }
  | {
      kind:
        | "absent"
        | "conflict"
        | "reserved"
        | "unresolved"
        | "finished"
        | "unavailable";
    };

const failure = (code: OperationFailure) => ({ ok: false as const, code });
const success = <T>(value: T) => ({ ok: true as const, value });
const scopedTurn = (input: DiscoveryTurnRequest) => [
  ...scopeValues(input),
  input.sessionId,
  input.turnId,
  input.idempotencyKey,
];

async function lockAuthority(
  client: VoiceTransaction,
  input: DiscoveryTurnRequest,
): Promise<OperationResult<Authority>> {
  const scope = scopeValues(input);
  // Match the M1 order: lock the call first, then the interview. The join only identifies the call.
  const {
    rows: [call],
  } = await client.query<{ sid: string; closed: boolean }>(
    `SELECT c.sid, c.closed FROM handovr_m1.calls c JOIN handovr_m1.interviews i ON i.call_sid = c.sid
      WHERE i.project_id = $1 AND i.id = $2 FOR UPDATE OF c`,
    scope,
  );
  const {
    rows: [row],
  } = await client.query<
    InterviewRow & { discovery_enabled: boolean; live: boolean }
  >(
    `SELECT i.*, live_until > clock_timestamp() AS live FROM handovr_m1.interviews i
      WHERE project_id = $1 AND id = $2 FOR UPDATE`,
    scope,
  );
  if (!row) return failure("scope_mismatch");
  const interview = canonicalInterview(row);
  if (interview.consentStatus === "withdrawn" || row.withdrawn_at)
    return failure("consent_withdrawn");
  const consent = interview.consentRecord;
  if (interview.consentStatus !== "granted" || !consent?.scopeAccepted)
    return failure("consent_required");
  if (interview.status !== "active" || call?.closed)
    return failure("invalid_state");
  if (
    !call ||
    !row.discovery_enabled ||
    !row.live ||
    !row.live_until ||
    row.session_sid !== input.sessionId ||
    interview.providerCall?.sessionId !== input.sessionId ||
    interview.providerCall.callId !== call.sid ||
    !interview.startedAt
  )
    return failure("lease_lost");
  if (interview.revision !== input.expectedInterviewRevision)
    return failure("revision_conflict");
  return success({
    interview,
    liveUntil: row.live_until,
    from: new Date(
      Math.max(
        Date.parse(interview.startedAt),
        Date.parse(consent.consentedAt),
      ),
    ),
  });
}

async function operation(
  client: VoiceTransaction,
  input: DiscoveryTurnRequest,
) {
  const { rows } = await client.query<Operation>(
    `SELECT *, lease_until > clock_timestamp() AS lease_valid FROM handovr_m1.discovery_operations
      WHERE project_id = $1 AND interview_id = $2 AND (operation_key = $3 OR turn_id = $4)`,
    [...scopeValues(input), input.idempotencyKey, input.turnId],
  );
  return rows;
}

function matches(row: Operation, input: DiscoveryTurnRequest) {
  return (
    row.operation_key === input.idempotencyKey &&
    row.turn_id === input.turnId &&
    row.session_sid === input.sessionId &&
    row.interview_revision === input.expectedInterviewRevision
  );
}

async function admitted(
  client: VoiceTransaction,
  input: DiscoveryTurnRequest,
  authority: Authority,
) {
  const {
    rows: [row],
  } = await client.query<{ sequence: number; newest: boolean }>(
    `SELECT t.sequence, NOT EXISTS (
      SELECT 1 FROM handovr_m1.turns n WHERE n.project_id = t.project_id AND n.interview_id = t.interview_id
        AND n.session_sid = t.session_sid AND n.role = 'user' AND n.sequence > t.sequence
      ) AS newest FROM handovr_m1.turns t
      WHERE t.project_id = $1 AND t.interview_id = $2 AND t.session_sid = $3 AND t.turn_id = $4 AND t.event_id = $5
        AND t.role = 'user' AND t.recorded_at >= $6 AND t.recorded_at < $7`,
    [...scopedTurn(input), authority.from, authority.liveUntil],
  );
  return row;
}

async function loadContext(
  client: VoiceTransaction,
  input: DiscoveryTurnRequest,
  authority: Authority,
  sequence: number,
) {
  const project = await readProject(client, input.projectId);
  if (!project) return;
  const { claims, gaps, contradictions, discovery } = await readKnowledge(
    client,
    input,
  );
  const { interview, liveUntil, from } = authority;
  const turns = await readSmeTurns(client, input, {
    sessionId: input.sessionId,
    from,
    until: liveUntil,
    through: sequence,
  });
  return {
    project,
    interview,
    turns,
    claims,
    gaps,
    contradictions,
    discovery:
      discovery ??
      initialDiscovery(
        { projectId: input.projectId, interviewId: input.interviewId },
        interview.startedAt!,
      ),
    currentTurnId: input.turnId,
    idempotencyKey: input.idempotencyKey,
  } satisfies AuthoritativeTurnContext;
}

export class PostgresDiscoveryRepository implements DiscoveryRepositoryPort {
  constructor(private readonly pool: Pool) {}

  async findCommittedTurnId(
    session: Session,
    eventId: string,
    signal: AbortSignal,
  ) {
    const {
      rows: [row],
    } = await transaction(
      this.pool,
      (client) =>
        client.query<{ turn_id: string }>(
          `SELECT t.turn_id FROM handovr_m1.turns t
          JOIN handovr_m1.interviews i ON i.project_id = t.project_id AND i.id = t.interview_id AND i.session_sid = t.session_sid
          JOIN handovr_m1.calls c ON c.sid = i.call_sid
          WHERE t.project_id = $1 AND t.interview_id = $2 AND t.session_sid = $3 AND t.event_id = $4
            AND t.role = 'user' AND NOT c.closed AND c.trace_id = $5 AND c.sid = $6
            AND i.revision = $7 AND i.discovery_enabled AND i.state->>'status' = 'active'
            AND i.state->>'consentStatus' = 'granted' AND i.withdrawn_at IS NULL
            AND t.recorded_at >= greatest((i.state->>'startedAt')::timestamptz,
              (i.state->'consentRecord'->>'consentedAt')::timestamptz)
            AND t.recorded_at < i.live_until AND i.live_until > clock_timestamp()`,
          [
            ...sessionValues(session),
            eventId,
            session.traceId,
            session.callSid,
            session.revision,
          ],
        ),
      databaseBudget(signal, session.liveUntil),
    );
    return row?.turn_id;
  }

  async reserve(
    input: DiscoveryTurnRequest,
    signal: AbortSignal,
  ): Promise<OperationResult<Reservation>> {
    if (!discoveryTurnRequestSchema.safeParse(input).success)
      return failure("invalid_state");
    return transaction<OperationResult<Reservation>>(
      this.pool,
      async (client) => {
        const authority = await lockAuthority(client, input);
        if (!authority.ok) return authority;
        const rows = await operation(client, input);
        const row = rows[0];
        if (row && (rows.length !== 1 || !matches(row, input)))
          return failure("duplicate");
        if (row?.result)
          return success({
            kind: "committed",
            result: turnChangesSchema.parse(row.result),
          });
        if (row?.finished_at) return success({ kind: "finished" });
        if (row?.lease_valid) return success({ kind: "in_progress" });
        if (row?.invocation_started_at) return success({ kind: "unresolved" });
        const current = await admitted(client, input, authority.value);
        if (!current) return failure("not_found");
        if (!current.newest) return failure("revision_conflict");
        const token = randomUUID();
        const lease = await client.query(
          `INSERT INTO handovr_m1.discovery_operations AS existing
          (project_id, interview_id, session_sid, turn_id, operation_key, interview_revision, token, lease_until)
          VALUES ($1,$2,$3,$4,$5,$6,$7, least($8, clock_timestamp() + interval '25 seconds'))
          ON CONFLICT (project_id, interview_id, operation_key) DO UPDATE
          SET token = EXCLUDED.token, lease_until = EXCLUDED.lease_until
          WHERE existing.lease_until <= clock_timestamp() AND existing.invocation_started_at IS NULL
            AND existing.finished_at IS NULL AND EXCLUDED.lease_until > clock_timestamp()`,
          [
            ...scopedTurn(input),
            input.expectedInterviewRevision,
            token,
            authority.value.liveUntil,
          ],
        );
        return lease.rowCount
          ? success({
              kind: "acquired",
              request: { ...input, reservationToken: token },
            })
          : failure("lease_lost");
      },
      databaseBudget(signal),
    ).catch((error: unknown) =>
      failure(
        error instanceof VoiceDatabaseDeadline
          ? "lease_lost"
          : "persistence_failure",
      ),
    );
  }

  async loadTurn(input: DiscoveryTurnRequest, signal: AbortSignal) {
    if (!discoveryTurnRequestSchema.safeParse(input).success)
      return failure("invalid_state");
    return transaction(
      this.pool,
      async (client) => {
        const authority = await lockAuthority(client, input);
        if (!authority.ok) return authority;
        const rows = await operation(client, input);
        const row = rows[0];
        if (row && (rows.length !== 1 || !matches(row, input)))
          return failure("duplicate");
        if (
          input.reservationToken &&
          !row?.result &&
          (row?.token !== input.reservationToken ||
            !row.lease_valid ||
            row.finished_at)
        )
          return failure("lease_lost");
        const current = await admitted(client, input, authority.value);
        if (!current) return failure("not_found");
        if (!current.newest && !row?.result)
          return failure("revision_conflict");
        const context = await loadContext(
          client,
          input,
          authority.value,
          current.sequence,
        );
        if (!context) return failure("not_found");
        return success({
          context,
          liveUntil: authority.value.liveUntil.getTime(),
          previousCommit: row?.result
            ? turnChangesSchema.parse(row.result)
            : undefined,
        });
      },
      databaseBudget(signal),
    ).catch((error: unknown) =>
      failure(
        error instanceof VoiceDatabaseDeadline
          ? "lease_lost"
          : "persistence_failure",
      ),
    );
  }

  async applyTurnChanges(
    command: ValidatedTurnApplication,
    input: DiscoveryTurnRequest,
    signal: AbortSignal,
  ) {
    if (!discoveryTurnRequestSchema.safeParse(input).success)
      return failure("invalid_state");
    let application;
    try {
      application = readValidatedTurnApplication(command).input;
    } catch {
      return failure("invalid_state");
    }
    if (
      application.projectId !== input.projectId ||
      application.interviewId !== input.interviewId ||
      application.turnId !== input.turnId ||
      application.idempotencyKey !== input.idempotencyKey
    )
      return failure("scope_mismatch");
    if (
      application.expectedInterviewRevision !== input.expectedInterviewRevision
    )
      return failure("revision_conflict");
    try {
      return await transaction(
        this.pool,
        async (client) => {
          const authority = await lockAuthority(client, input);
          if (!authority.ok) return authority;
          const rows = await operation(client, input);
          const row = rows[0];
          if (row && (rows.length !== 1 || !matches(row, input)))
            return failure("duplicate");
          if (row?.result) return success(turnChangesSchema.parse(row.result));
          if (
            !row ||
            row.token !== input.reservationToken ||
            !row.lease_valid ||
            row.finished_at
          )
            return failure("lease_lost");
          const current = await admitted(client, input, authority.value);
          if (!current) return failure("not_found");
          if (!current.newest) return failure("revision_conflict");
          const context = await loadContext(
            client,
            input,
            authority.value,
            current.sequence,
          );
          if (!context) return failure("not_found");
          try {
            validateTurnApplicationPreconditions(command, context);
          } catch {
            return failure("revision_conflict");
          }
          await saveKnowledge(client, application.changes);
          const saved = await client.query(
            `UPDATE handovr_m1.discovery_operations SET finished_at = clock_timestamp(), result = $5
            WHERE project_id = $1 AND interview_id = $2 AND operation_key = $3 AND token = $4
              AND lease_until > clock_timestamp() AND finished_at IS NULL`,
            [
              ...scopeValues(input),
              input.idempotencyKey,
              input.reservationToken,
              application.changes,
            ],
          );
          if (!saved.rowCount) throw new VoiceDatabaseDeadline("work");
          return success(application.changes);
        },
        databaseBudget(signal),
      );
    } catch (error) {
      if (error instanceof VoiceCommitUnconfirmed)
        return { ok: false, code: "commit_unconfirmed" } as const;
      return failure(
        error instanceof VoiceDatabaseDeadline
          ? "lease_lost"
          : "persistence_failure",
      );
    }
  }

  async reconcile(input: DiscoveryTurnRequest): Promise<Reconciliation> {
    if (!discoveryTurnRequestSchema.safeParse(input).success)
      return { kind: "conflict" };
    return transaction(
      this.pool,
      async (client): Promise<Reconciliation> => {
        // Synchronize with any writer whose COMMIT response could have been lost.
        const scoped = await client.query(
          `SELECT c.sid FROM handovr_m1.calls c JOIN handovr_m1.interviews i ON i.call_sid = c.sid
          WHERE i.project_id = $1 AND i.id = $2 AND i.session_sid = $3 FOR SHARE OF c`,
          [...scopeValues(input), input.sessionId],
        );
        if (!scoped.rowCount) return { kind: "conflict" };
        const rows = await operation(client, input);
        const row = rows[0];
        if (!row) {
          const canonical = await client.query(
            `SELECT 1 FROM handovr_m1.turns WHERE project_id = $1 AND interview_id = $2
            AND session_sid = $3 AND turn_id = $4 AND event_id = $5 AND role = 'user'`,
            scopedTurn(input),
          );
          return { kind: canonical.rowCount ? "absent" : "conflict" };
        }
        if (rows.length !== 1 || !matches(row, input))
          return { kind: "conflict" };
        if (row.result)
          return {
            kind: "committed",
            result: turnChangesSchema.parse(row.result),
          };
        if (row.finished_at) return { kind: "finished" };
        return { kind: row.invocation_started_at ? "unresolved" : "reserved" };
      },
      databaseBudget(),
    ).catch(() => ({ kind: "unavailable" }));
  }

  async listUnapplied(session: Session) {
    return transaction(
      this.pool,
      async (client) => {
        const { rows } = await client.query<{
          turn_id: string;
          event_id: string;
          sequence: number;
          consent_status: string;
          lifecycle: string;
          operation_status: "absent" | "reserved" | "unresolved" | "finished";
        }>(
          `SELECT t.turn_id, t.event_id, t.sequence, i.state->>'consentStatus' AS consent_status,
          i.state->>'status' AS lifecycle, CASE
            WHEN o.finished_at IS NOT NULL THEN 'finished'
            WHEN o.invocation_started_at IS NOT NULL THEN 'unresolved'
            WHEN o.operation_key IS NOT NULL THEN 'reserved' ELSE 'absent'
          END AS operation_status
          FROM handovr_m1.turns t
          JOIN handovr_m1.interviews i ON i.project_id = t.project_id AND i.id = t.interview_id AND i.session_sid = t.session_sid
          JOIN handovr_m1.calls c ON c.sid = i.call_sid AND c.trace_id = $4 AND c.sid = $5
          LEFT JOIN handovr_m1.discovery_operations o ON o.project_id = t.project_id AND o.interview_id = t.interview_id AND o.turn_id = t.turn_id
          WHERE t.project_id = $1 AND t.interview_id = $2 AND t.session_sid = $3 AND t.role = 'user'
            AND i.discovery_enabled AND o.result IS NULL ORDER BY t.sequence LIMIT 1024`,
          [...sessionValues(session), session.traceId, session.callSid],
        );
        return rows;
      },
      databaseBudget(),
    );
  }

  async beginInvocation(
    input: DiscoveryTurnRequest,
    signal: AbortSignal,
    modelId: string,
    promptVersion: string,
  ) {
    return transaction(
      this.pool,
      async (client) => {
        const authority = await lockAuthority(client, input);
        if (!authority.ok) return false;
        const turn = await admitted(client, input, authority.value);
        if (!turn?.newest) return false;
        const began = await client.query(
          `UPDATE handovr_m1.discovery_operations SET invocation_started_at = clock_timestamp()
          WHERE project_id = $1 AND interview_id = $2 AND operation_key = $3 AND token = $4
            AND invocation_started_at IS NULL AND finished_at IS NULL AND lease_until > clock_timestamp()`,
          [...scopeValues(input), input.idempotencyKey, input.reservationToken],
        );
        if (!began.rowCount) return false;
        await client.query(
          `INSERT INTO handovr_m1.discovery_usage (project_id, interview_id, operation_key, provider, model_id, prompt_version)
          VALUES ($1,$2,$3,'openai',$4,$5)`,
          [...scopeValues(input), input.idempotencyKey, modelId, promptVersion],
        );
        return true;
      },
      databaseBudget(signal),
    ).catch(() => false);
  }

  async recordObservation(
    input: DiscoveryTurnRequest,
    events: readonly DiscoveryObservation[],
  ) {
    await transaction(
      this.pool,
      async (client) => {
        for (const event of events) {
          await client.query(
            `INSERT INTO handovr_m1.discovery_events
            (event_id, project_id, interview_id, turn_id, trace_id, stage, elapsed_ms) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [
              randomUUID(),
              ...scopeValues(input),
              input.turnId,
              event.traceId,
              event.event,
              event.elapsedMs ?? null,
            ],
          );
          if (event.event === "model_responded") {
            await client.query(
              `UPDATE handovr_m1.discovery_usage SET finished_at = clock_timestamp(), outcome = $4,
              input_tokens = $5, output_tokens = $6, estimated_micro_usd = $7
              WHERE project_id = $1 AND interview_id = $2 AND operation_key = $3 AND finished_at IS NULL`,
              [
                ...scopeValues(input),
                input.idempotencyKey,
                event.outcome,
                event.inputTokens ?? null,
                event.outputTokens ?? null,
                event.estimatedMicroUsd ?? null,
              ],
            );
          }
        }
      },
      databaseBudget(AbortSignal.timeout(300)),
    );
  }

  async settle(input: DiscoveryTurnRequest, outcome: DiscoveryOutcome) {
    if (
      outcome.kind === "continue" ||
      outcome.kind === "replay" ||
      (outcome.kind === "failure" && outcome.reason === "commit_unconfirmed")
    )
      return;
    await transaction(
      this.pool,
      async (client) => {
        await client.query(
          `UPDATE handovr_m1.discovery_operations SET finished_at = clock_timestamp(), control_outcome = $5
          WHERE project_id = $1 AND interview_id = $2 AND operation_key = $3 AND token = $4 AND finished_at IS NULL`,
          [
            ...scopeValues(input),
            input.idempotencyKey,
            input.reservationToken,
            outcome.kind,
          ],
        );
      },
      databaseBudget(AbortSignal.timeout(300)),
    );
  }
}
