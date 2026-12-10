import { randomUUID } from "node:crypto";
import {
  discoveryStateSchema,
  knowledgeGapSchema,
  potentialContradictionSchema,
} from "@handovr/contracts";
import {
  assessCompletion,
  discoveryCompletionAssessmentSchema,
  type ClosureReason,
  type DiscoveryCompletionAssessment,
} from "@handovr/discovery/runtime";
import { z } from "zod";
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
  callerStopEventId?: string | undefined;
};

const completionStateSchema = z.object({
  discovery: discoveryStateSchema,
  gaps: z.array(knowledgeGapSchema),
  contradictions: z.array(potentialContradictionSchema),
});

// Only the winning local terminal transaction may derive a fallback assessment.
// The call and interview locks serialize this read with discovery and withdrawal.
async function readCallerStopAssessment(
  client: VoiceTransaction,
  scope: Scope,
  eventId: string,
) {
  const {
    rows: [row],
  } = await client.query(
    `SELECT s.payload AS discovery,
      ARRAY(SELECT payload FROM handovr_m1.gaps WHERE project_id = $1 AND interview_id = $2 ORDER BY id) AS gaps,
      ARRAY(SELECT payload FROM handovr_m1.contradictions WHERE project_id = $1 AND interview_id = $2 ORDER BY id) AS contradictions
    FROM handovr_m1.interviews i
    JOIN handovr_m1.calls c ON c.sid = i.call_sid AND c.closed_at IS NOT NULL
    JOIN handovr_m1.discovery_states s ON s.project_id = i.project_id AND s.interview_id = i.id
    WHERE i.project_id = $1 AND i.id = $2 AND i.discovery_enabled AND i.withdrawn_at IS NULL
      AND i.state->>'status' = 'completed' AND i.state->>'consentStatus' = 'granted'
      AND i.state->'consentRecord'->'scopeAccepted' = 'true'::jsonb
      AND EXISTS (
        SELECT 1 FROM handovr_m1.turns t
        WHERE t.project_id = i.project_id AND t.interview_id = i.id
          AND t.session_sid = i.session_sid AND t.event_id = $3 AND t.role = 'user'
          AND t.recorded_at >= greatest((i.state->>'startedAt')::timestamptz, (i.state->'consentRecord'->>'consentedAt')::timestamptz)
          AND t.recorded_at < least(i.live_until, c.closed_at)
      )`,
    [...scopeValues(scope), eventId],
  );
  const state = completionStateSchema.safeParse(row);
  if (!state.success) return;
  return {
    completion: assessCompletion(state.data),
    sourceRevision: state.data.discovery.revision,
  };
}

export async function recordDiscoveryHandoff(
  client: VoiceTransaction,
  scope: Scope,
  decision?: DiscoveryClosure,
  callerStopEventId?: string,
) {
  const fallback =
    callerStopEventId &&
    decision?.reason === "caller_stop" &&
    decision.transportReason === "discovery" &&
    decision.completion === undefined &&
    decision.sourceRevision === undefined
      ? await readCallerStopAssessment(client, scope, callerStopEventId)
      : undefined;
  const completion = decision?.completion ?? fallback?.completion;
  const bind = scopeValues(scope);
  await client.query(
    `INSERT INTO handovr_m1.discovery_completion AS existing
      (project_id, interview_id, source_revision, discovery_reason, assessment, termination_event, assessed_at)
    SELECT i.project_id, i.id, coalesce(s.revision, 0), chosen.reason, chosen.assessment, $6,
      CASE WHEN chosen.assessment IS NOT NULL THEN clock_timestamp() END
    FROM handovr_m1.interviews i
    LEFT JOIN handovr_m1.discovery_states s ON s.project_id = i.project_id AND s.interview_id = i.id
    LEFT JOIN LATERAL (
      SELECT o.decision->'closure' AS closure
      FROM handovr_m1.turns t
      LEFT JOIN handovr_m1.discovery_operations o ON o.project_id = t.project_id AND o.interview_id = t.interview_id
        AND o.turn_id = t.turn_id AND (o.decision->>'discoveryRevision')::integer = coalesce(s.revision, 0)
      WHERE t.project_id = i.project_id AND t.interview_id = i.id AND t.session_sid = i.session_sid AND t.role = 'user'
      ORDER BY t.sequence DESC LIMIT 1
    ) last_turn ON true
    CROSS JOIN LATERAL (
      SELECT coalesce(last_turn.closure->>'reason',
               CASE WHEN $5::integer IS NULL OR $5 = coalesce(s.revision,0) THEN $3::text END) AS reason,
             CASE WHEN last_turn.closure IS NOT NULL THEN last_turn.closure->'completion'
                  WHEN $5::integer IS NULL OR $5 = coalesce(s.revision,0) THEN $4::jsonb END AS assessment
    ) chosen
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
      completion ? discoveryCompletionAssessmentSchema.parse(completion) : null,
      decision?.sourceRevision ?? fallback?.sourceRevision ?? null,
      decision?.transportReason ?? null,
    ],
  );
  await advanceGeneration(client, scope);
}

// The caller holds the interview lock. Voice paths also hold the call lock.
// The view supplies the same evidence cutoff for first handoff, review and the bounded drain.
export async function advanceGeneration(
  client: VoiceTransaction,
  scope: Scope,
) {
  const bind = scopeValues(scope);
  await client.query(
    `INSERT INTO handovr_m1.generation_jobs AS existing
      (id, project_id, interview_id, idempotency_key, source_revision, source_review_revision, source_sequence, available_at, replaces_job_id)
    SELECT $3, s.project_id, s.interview_id, 'generation:initial:' || s.source_revision || ':' || s.source_review_revision,
      s.source_revision, s.source_review_revision, s.source_sequence, s.available_at, prior.id
    FROM handovr_m1.generation_sources s
    LEFT JOIN LATERAL (
      SELECT j.id FROM handovr_m1.generation_jobs j WHERE j.project_id = s.project_id AND j.interview_id = s.interview_id
        AND j.source_review_revision < s.source_review_revision ORDER BY j.source_review_revision DESC LIMIT 1
    ) prior ON true
    WHERE s.project_id = $1 AND s.interview_id = $2 AND NOT EXISTS (
      SELECT 1 FROM handovr_m1.generation_jobs j WHERE j.project_id = s.project_id AND j.interview_id = s.interview_id AND j.status = 'succeeded'
    )
    ON CONFLICT (project_id, interview_id, source_revision, source_review_revision) DO UPDATE
      SET source_sequence = EXCLUDED.source_sequence, updated_at = clock_timestamp()
      WHERE existing.attempt = 0 AND existing.status = 'pending' AND clock_timestamp() < existing.available_at
        AND existing.source_sequence < EXCLUDED.source_sequence`,
    [...bind, "job:" + randomUUID()],
  );
  await client.query(
    `UPDATE handovr_m1.generation_requirements r SET status = 'superseded'
      FROM handovr_m1.interviews i WHERE r.project_id = $1 AND r.interview_id = $2
        AND i.project_id = r.project_id AND i.id = r.interview_id
        AND r.status IN ('awaiting_authorization','authorized') AND r.review_revision < i.review_revision`,
    bind,
  );
  await client.query(
    `INSERT INTO handovr_m1.generation_requirements
      (project_id, interview_id, discovery_revision, review_revision, source_sequence, previous_job_id)
    SELECT s.project_id, s.interview_id, s.source_revision, s.source_review_revision, s.source_sequence, prior.id
    FROM handovr_m1.generation_sources s
    JOIN LATERAL (
      SELECT j.id FROM handovr_m1.generation_jobs j WHERE j.project_id = s.project_id AND j.interview_id = s.interview_id
        AND j.status = 'succeeded' AND j.source_review_revision < s.source_review_revision
        ORDER BY j.source_review_revision DESC LIMIT 1
    ) prior ON true WHERE s.project_id = $1 AND s.interview_id = $2
    ON CONFLICT (project_id, interview_id, discovery_revision, review_revision) DO NOTHING`,
    bind,
  );
}

export async function cancelGenerationForWithdrawal(
  client: VoiceTransaction,
  scope: Scope,
) {
  const bind = scopeValues(scope);
  await client.query(
    `UPDATE handovr_m1.generation_jobs SET status = 'cancelled', failure = 'withdrawn',
      lease_token = NULL, lease_owner = NULL, lease_until = NULL, updated_at = clock_timestamp(), completed_at = clock_timestamp()
      WHERE project_id = $1 AND interview_id = $2 AND status IN ('pending','leased')`,
    bind,
  );
  await client.query(
    `UPDATE handovr_m1.generation_requirements SET status = 'withdrawn'
      WHERE project_id = $1 AND interview_id = $2 AND status IN ('awaiting_authorization','authorized')`,
    bind,
  );
}
