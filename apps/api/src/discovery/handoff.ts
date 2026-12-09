import { randomUUID } from "node:crypto";
import {
  discoveryCompletionAssessmentSchema,
  type ClosureReason,
  type DiscoveryCompletionAssessment,
} from "@handovr/discovery/runtime";
import type { VoiceTransaction } from "../voice/postgres.js";
import { scopeValues, type Scope } from "./records.js";

export type DiscoveryClosure = {
  reason?: ClosureReason | undefined;
  transportReason?:
    | "provider_callback"
    | "disconnect"
    | "timeout"
    | "silence"
    | "budget"
    | "discovery"
    | "withdraw"
    | "error"
    | "shutdown";
  completion?: DiscoveryCompletionAssessment | undefined;
  sourceRevision?: number | undefined;
};

export async function recordDiscoveryHandoff(
  client: VoiceTransaction,
  scope: Scope,
  decision?: DiscoveryClosure,
) {
  const bind = scopeValues(scope);
  await client.query(
    `INSERT INTO handovr_m1.discovery_completion AS existing
      (project_id, interview_id, source_revision, discovery_reason, assessment, termination_event, assessed_at)
      SELECT i.project_id, i.id, coalesce(s.revision, 0),
        CASE WHEN $5::integer IS NULL OR $5 = coalesce(s.revision,0) THEN $3::text END,
        CASE WHEN $5::integer IS NULL OR $5 = coalesce(s.revision,0) THEN $4::jsonb END, $6,
        CASE WHEN ($5::integer IS NULL OR $5 = coalesce(s.revision,0)) AND $4::jsonb IS NOT NULL
          THEN clock_timestamp() END
      FROM handovr_m1.interviews i
      LEFT JOIN handovr_m1.discovery_states s ON s.project_id = i.project_id AND s.interview_id = i.id
      WHERE i.project_id = $1 AND i.id = $2 AND i.discovery_enabled
        AND i.state->>'status' IN ('completed','interrupted','failed','cancelled')
      ON CONFLICT (project_id, interview_id) DO UPDATE SET
        discovery_reason = coalesce(existing.discovery_reason, excluded.discovery_reason),
        assessment = coalesce(existing.assessment, excluded.assessment),
        assessed_at = coalesce(existing.assessed_at, excluded.assessed_at)
      WHERE existing.source_revision = excluded.source_revision AND existing.discovery_reason IS NULL`,
    [
      ...bind,
      decision?.reason ?? null,
      decision?.completion
        ? discoveryCompletionAssessmentSchema.parse(decision.completion)
        : null,
      decision?.sourceRevision ?? null,
      decision?.transportReason ?? null,
    ],
  );

  // A signed callback can close before the M1 evidence drain. Source sequence is sealed
  // when the drain window expires. An evidence-only insert can advance it before then.
  await client.query(
    `INSERT INTO handovr_m1.generation_jobs AS existing
      (id, project_id, interview_id, idempotency_key, source_revision, source_review_revision, source_sequence, available_at)
      SELECT $3, i.project_id, i.id, 'generation:initial', d.source_revision, i.review_revision, evidence.last_sequence,
        greatest(clock_timestamp(), least(i.live_until, coalesce(c.closed_at, clock_timestamp())) + interval '5 seconds')
      FROM handovr_m1.interviews i
      JOIN handovr_m1.calls c ON c.sid = i.call_sid
      JOIN handovr_m1.discovery_completion d ON d.project_id = i.project_id AND d.interview_id = i.id
      JOIN LATERAL (
        SELECT max(t.sequence) AS last_sequence FROM handovr_m1.turns t
          WHERE t.project_id = i.project_id AND t.interview_id = i.id AND t.session_sid = i.session_sid AND t.role = 'user'
            AND t.recorded_at >= greatest((i.state->>'startedAt')::timestamptz, (i.state->'consentRecord'->>'consentedAt')::timestamptz)
            AND t.recorded_at < least(i.live_until, coalesce(c.closed_at, clock_timestamp()))
      ) evidence ON evidence.last_sequence IS NOT NULL
      WHERE i.project_id = $1 AND i.id = $2 AND i.discovery_enabled
        AND i.state->>'consentStatus' = 'granted' AND i.withdrawn_at IS NULL
        AND i.state->>'status' IN ('completed','interrupted','failed')
      ON CONFLICT (project_id, interview_id, idempotency_key) DO UPDATE
        SET source_sequence = EXCLUDED.source_sequence, updated_at = clock_timestamp()
        WHERE existing.attempt = 0 AND existing.status = 'pending' AND clock_timestamp() < existing.available_at
          AND existing.source_sequence < EXCLUDED.source_sequence`,
    [...bind, "job:" + randomUUID()],
  );
}

export async function cancelGenerationForWithdrawal(
  client: VoiceTransaction,
  scope: Scope,
) {
  await client.query(
    `UPDATE handovr_m1.generation_jobs SET status = 'cancelled', failure = 'withdrawn',
      lease_token = NULL, lease_owner = NULL, lease_until = NULL, updated_at = clock_timestamp(), completed_at = clock_timestamp()
      WHERE project_id = $1 AND interview_id = $2 AND status IN ('pending','leased')`,
    scopeValues(scope),
  );
}
