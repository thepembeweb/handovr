
ALTER TABLE handovr_m1.generation_jobs
  ADD COLUMN replaces_job_id text,
  ADD CONSTRAINT generation_source_unique UNIQUE
    (project_id, interview_id, source_revision, source_review_revision),
  ADD CONSTRAINT generation_replaces_scoped FOREIGN KEY
    (project_id, interview_id, replaces_job_id)
    REFERENCES handovr_m1.generation_jobs (project_id, interview_id, id),
  ADD CHECK (replaces_job_id IS DISTINCT FROM id);

CREATE TABLE handovr_m1.generation_requirements (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  discovery_revision integer NOT NULL CHECK (discovery_revision >= 0),
  review_revision integer NOT NULL CHECK (review_revision > 0),
  source_sequence integer NOT NULL CHECK (source_sequence > 0),
  previous_job_id text NOT NULL,
  status text NOT NULL DEFAULT 'awaiting_authorization'
    CHECK (status IN ('awaiting_authorization','superseded','withdrawn')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (project_id, interview_id, discovery_revision, review_revision),
  FOREIGN KEY (project_id, interview_id, previous_job_id)
    REFERENCES handovr_m1.generation_jobs (project_id, interview_id, id)
);

CREATE VIEW handovr_m1.generation_sources WITH (security_invoker = true) AS
  SELECT i.project_id, i.id AS interview_id, d.source_revision, i.review_revision AS source_review_revision,
    evidence.last_sequence AS source_sequence, least(i.live_until, c.closed_at) + interval '5 seconds' AS available_at
  FROM handovr_m1.interviews i
  JOIN handovr_m1.calls c ON c.sid = i.call_sid AND c.closed_at IS NOT NULL
  JOIN handovr_m1.discovery_completion d ON d.project_id = i.project_id AND d.interview_id = i.id
  JOIN LATERAL (
    SELECT max(t.sequence) AS last_sequence FROM handovr_m1.turns t
    WHERE t.project_id = i.project_id AND t.interview_id = i.id AND t.session_sid = i.session_sid AND t.role = 'user'
      AND t.recorded_at >= greatest((i.state->>'startedAt')::timestamptz, (i.state->'consentRecord'->>'consentedAt')::timestamptz)
      AND t.recorded_at < least(i.live_until, c.closed_at)
  ) evidence ON evidence.last_sequence IS NOT NULL
  WHERE i.discovery_enabled AND i.withdrawn_at IS NULL
    AND i.state->>'consentStatus' = 'granted' AND i.state->'consentRecord'->'scopeAccepted' = 'true'::jsonb
    AND i.state->>'status' IN ('completed','interrupted','failed');

-- Recover interviews stranded by a pre-005 review while preserving the cancelled job and its attempts.
INSERT INTO handovr_m1.generation_jobs
  (id, project_id, interview_id, idempotency_key, source_revision, source_review_revision, source_sequence, available_at, replaces_job_id)
SELECT 'job:' || gen_random_uuid(), s.project_id, s.interview_id,
  'generation:initial:' || s.source_revision || ':' || s.source_review_revision,
  s.source_revision, s.source_review_revision, s.source_sequence, s.available_at, prior.id
FROM handovr_m1.generation_sources s
JOIN LATERAL (
  SELECT j.id FROM handovr_m1.generation_jobs j
    WHERE j.project_id = s.project_id AND j.interview_id = s.interview_id
      AND j.failure = 'source_changed' AND j.status = 'cancelled'
      AND j.source_review_revision < s.source_review_revision
    ORDER BY j.source_review_revision DESC LIMIT 1
) prior ON true
WHERE NOT EXISTS (
  SELECT 1 FROM handovr_m1.generation_jobs j
    WHERE j.project_id = s.project_id AND j.interview_id = s.interview_id AND j.status = 'succeeded'
)
ON CONFLICT (project_id, interview_id, source_revision, source_review_revision) DO NOTHING;

INSERT INTO handovr_m1.generation_requirements
  (project_id, interview_id, discovery_revision, review_revision, source_sequence, previous_job_id)
SELECT s.project_id, s.interview_id, s.source_revision, s.source_review_revision, s.source_sequence, prior.id
FROM handovr_m1.generation_sources s
JOIN LATERAL (
  SELECT j.id FROM handovr_m1.generation_jobs j
    WHERE j.project_id = s.project_id AND j.interview_id = s.interview_id
      AND j.status = 'succeeded' AND j.source_review_revision < s.source_review_revision
    ORDER BY j.source_review_revision DESC LIMIT 1
) prior ON true;

ALTER TABLE handovr_m1.discovery_operations
  ADD COLUMN decision jsonb,
  ADD COLUMN assistant_turn_id text,
  ADD COLUMN assistant_role text GENERATED ALWAYS AS ('assistant'::text) STORED,
  ADD CONSTRAINT discovery_decision_bounded CHECK (
    decision IS NULL OR (jsonb_typeof(decision) = 'object' AND decision->>'version' IS NOT DISTINCT FROM '1'
      AND octet_length(decision::text) <= 65536 AND finished_at IS NOT NULL)
  ),
  ADD CONSTRAINT decision_assistant_requires_decision CHECK (assistant_turn_id IS NULL OR decision IS NOT NULL),
  ADD CONSTRAINT decision_assistant_unique UNIQUE (project_id, interview_id, assistant_turn_id),
  ADD CONSTRAINT operation_turn_identity UNIQUE (project_id, interview_id, operation_key, turn_id),
  ADD CONSTRAINT decision_assistant_scoped FOREIGN KEY (project_id, interview_id, assistant_turn_id, assistant_role)
    REFERENCES handovr_m1.turns (project_id, interview_id, turn_id, role);

ALTER TABLE handovr_m1.discovery_usage
  ADD COLUMN invocation_id uuid UNIQUE,
  ADD COLUMN invocation_entered_at timestamptz,
  ADD CHECK (invocation_entered_at IS NULL OR invocation_id IS NOT NULL);

ALTER TABLE handovr_m1.discovery_events
  ADD COLUMN observation_index integer CHECK (observation_index BETWEEN 0 AND 63),
  ADD COLUMN metadata jsonb CHECK (jsonb_typeof(metadata) = 'object' AND octet_length(metadata::text) <= 4096),
  ADD COLUMN operation_key text,
  ADD CONSTRAINT observation_operation_scope FOREIGN KEY (project_id, interview_id, operation_key, turn_id)
    REFERENCES handovr_m1.discovery_operations (project_id, interview_id, operation_key, turn_id),
  ADD CONSTRAINT observation_identity UNIQUE (project_id, interview_id, turn_id, trace_id, observation_index),
  ADD CHECK (num_nonnulls(observation_index, metadata, operation_key) IN (0, 3));
