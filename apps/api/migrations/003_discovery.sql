
CREATE TABLE handovr_m1.users (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE handovr_m1.projects
  ADD COLUMN creator_id text REFERENCES handovr_m1.users,
  ADD COLUMN objective jsonb CHECK (jsonb_typeof(objective) = 'object' AND pg_column_size(objective) <= 24000),
  ADD COLUMN status text CHECK (status IN ('draft','active','paused','completed','archived')),
  ADD COLUMN created_at timestamptz,
  ADD COLUMN updated_at timestamptz,
  ADD COLUMN revision integer CHECK (revision >= 0),
  ADD CONSTRAINT project_details_complete CHECK (
    num_nonnulls(creator_id, objective, status, created_at, updated_at, revision) IN (0, 6)
  );

ALTER TABLE handovr_m1.participants
  ADD COLUMN display_name text CHECK (char_length(display_name) BETWEEN 1 AND 120),
  ADD COLUMN created_at timestamptz,
  ADD CONSTRAINT participant_details_complete CHECK ((display_name IS NULL) = (created_at IS NULL));

ALTER TABLE handovr_m1.interviews
  ADD COLUMN discovery_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE handovr_m1.turns
  ADD CONSTRAINT turns_scoped_role UNIQUE (project_id, interview_id, turn_id, role);

CREATE TABLE handovr_m1.discovery_states (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 131072),
  PRIMARY KEY (project_id, interview_id),
  FOREIGN KEY (project_id, interview_id) REFERENCES handovr_m1.interviews,
  CHECK (payload->>'projectId' IS NOT DISTINCT FROM project_id),
  CHECK (payload->>'interviewId' IS NOT DISTINCT FROM interview_id),
  CHECK ((payload->>'revision')::integer IS NOT DISTINCT FROM revision)
);

CREATE TABLE handovr_m1.discovery_assessment_evidence (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  dimension text NOT NULL CHECK (dimension IN ('purpose','trigger','inputs','outputs','activities','actors','decisions','rules','exceptions','dependencies','controls','ownership')),
  turn_id text NOT NULL,
  role text GENERATED ALWAYS AS ('user'::text) STORED,
  PRIMARY KEY (project_id, interview_id, dimension, turn_id),
  FOREIGN KEY (project_id, interview_id) REFERENCES handovr_m1.discovery_states,
  FOREIGN KEY (project_id, interview_id, turn_id, role) REFERENCES handovr_m1.turns (project_id, interview_id, turn_id, role)
);

CREATE TABLE handovr_m1.claims (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  id text NOT NULL,
  revision integer NOT NULL CHECK (revision >= 0),
  supersedes_id text,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 65536),
  PRIMARY KEY (project_id, interview_id, id),
  UNIQUE (project_id, interview_id, supersedes_id),
  FOREIGN KEY (project_id, interview_id) REFERENCES handovr_m1.interviews,
  FOREIGN KEY (project_id, interview_id, supersedes_id) REFERENCES handovr_m1.claims,
  CHECK (supersedes_id IS DISTINCT FROM id),
  CHECK (payload->>'projectId' IS NOT DISTINCT FROM project_id),
  CHECK (payload->>'interviewId' IS NOT DISTINCT FROM interview_id),
  CHECK (payload->>'id' IS NOT DISTINCT FROM id),
  CHECK (payload->>'supersedesClaimId' IS NOT DISTINCT FROM supersedes_id),
  CHECK ((payload->>'revision')::integer IS NOT DISTINCT FROM revision)
);

CREATE TABLE handovr_m1.claim_evidence (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  claim_id text NOT NULL,
  turn_id text NOT NULL,
  role text GENERATED ALWAYS AS ('user'::text) STORED,
  PRIMARY KEY (project_id, interview_id, claim_id, turn_id),
  FOREIGN KEY (project_id, interview_id, claim_id) REFERENCES handovr_m1.claims,
  FOREIGN KEY (project_id, interview_id, turn_id, role) REFERENCES handovr_m1.turns (project_id, interview_id, turn_id, role)
);

CREATE TABLE handovr_m1.gaps (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  id text NOT NULL,
  revision integer NOT NULL CHECK (revision >= 0),
  objective_key text NOT NULL CHECK (objective_key ~ '^[0-9a-f]{64}$'),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 65536),
  PRIMARY KEY (project_id, interview_id, id),
  FOREIGN KEY (project_id, interview_id) REFERENCES handovr_m1.interviews,
  CHECK (payload->>'projectId' IS NOT DISTINCT FROM project_id),
  CHECK (payload->>'interviewId' IS NOT DISTINCT FROM interview_id),
  CHECK (payload->>'id' IS NOT DISTINCT FROM id),
  CHECK ((payload->>'revision')::integer IS NOT DISTINCT FROM revision)
);
CREATE UNIQUE INDEX unique_open_gap ON handovr_m1.gaps (project_id, interview_id, objective_key)
  WHERE payload->>'status' = 'open';

CREATE TABLE handovr_m1.gap_claims (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  gap_id text NOT NULL,
  claim_id text NOT NULL,
  relationship text NOT NULL CHECK (relationship IN ('related','resolving')),
  PRIMARY KEY (project_id, interview_id, gap_id, claim_id, relationship),
  FOREIGN KEY (project_id, interview_id, gap_id) REFERENCES handovr_m1.gaps,
  FOREIGN KEY (project_id, interview_id, claim_id) REFERENCES handovr_m1.claims
);

CREATE TABLE handovr_m1.contradictions (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  id text NOT NULL,
  claim_set_hash text NOT NULL CHECK (claim_set_hash ~ '^[0-9a-f]{64}$'),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 65536),
  PRIMARY KEY (project_id, interview_id, id),
  FOREIGN KEY (project_id, interview_id) REFERENCES handovr_m1.interviews,
  CHECK (payload->>'projectId' IS NOT DISTINCT FROM project_id),
  CHECK (payload->>'interviewId' IS NOT DISTINCT FROM interview_id),
  CHECK (payload->>'id' IS NOT DISTINCT FROM id)
);
CREATE UNIQUE INDEX unique_open_contradiction ON handovr_m1.contradictions (project_id, interview_id, claim_set_hash)
  WHERE payload->>'resolutionStatus' = 'open';

CREATE TABLE handovr_m1.contradiction_claims (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  contradiction_id text NOT NULL,
  claim_id text NOT NULL,
  PRIMARY KEY (project_id, interview_id, contradiction_id, claim_id),
  FOREIGN KEY (project_id, interview_id, contradiction_id) REFERENCES handovr_m1.contradictions,
  FOREIGN KEY (project_id, interview_id, claim_id) REFERENCES handovr_m1.claims
);

CREATE TABLE handovr_m1.discovery_operations (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  operation_key text NOT NULL,
  turn_id text NOT NULL,
  session_sid text NOT NULL,
  interview_revision integer NOT NULL CHECK (interview_revision >= 0),
  role text GENERATED ALWAYS AS ('user'::text) STORED,
  token uuid NOT NULL UNIQUE,
  lease_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  invocation_started_at timestamptz,
  finished_at timestamptz,
  control_outcome text CHECK (control_outcome IN ('clarify_intent','resume_discovery','close','failure','cancelled')),
  result jsonb CHECK (jsonb_typeof(result) = 'object' AND pg_column_size(result) <= 1048576),
  PRIMARY KEY (project_id, interview_id, operation_key),
  UNIQUE (project_id, interview_id, turn_id),
  FOREIGN KEY (project_id, interview_id, session_sid) REFERENCES handovr_m1.interviews (project_id,id,session_sid),
  FOREIGN KEY (project_id, interview_id, turn_id, role) REFERENCES handovr_m1.turns (project_id, interview_id, turn_id, role),
  CHECK (result IS NULL OR (finished_at IS NOT NULL AND control_outcome IS NULL)),
  CHECK (control_outcome IS NULL OR finished_at IS NOT NULL)
);

CREATE TABLE handovr_m1.questions (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  assistant_turn_id text NOT NULL,
  source_turn_id text,
  objective_key text NOT NULL CHECK (char_length(objective_key) BETWEEN 1 AND 500),
  intent text NOT NULL CHECK (intent IN ('clarify','clarify_stop','confirm','investigate_contradiction','explore_exception','resolve_gap','explore_dimension')),
  attempt integer CHECK (attempt BETWEEN 1 AND 3),
  submitted_at timestamptz,
  assistant_role text GENERATED ALWAYS AS ('assistant'::text) STORED,
  user_role text GENERATED ALWAYS AS ('user'::text) STORED,
  PRIMARY KEY (project_id, interview_id, assistant_turn_id),
  FOREIGN KEY (project_id, interview_id, assistant_turn_id, assistant_role) REFERENCES handovr_m1.turns (project_id, interview_id, turn_id, role),
  FOREIGN KEY (project_id, interview_id, source_turn_id, user_role) REFERENCES handovr_m1.turns (project_id, interview_id, turn_id, role)
);

CREATE TABLE handovr_m1.question_answers (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  answer_id text NOT NULL,
  question_id text NOT NULL,
  delivery text NOT NULL CHECK (delivery IN ('generated','pending','partially_delivered','confirmed_delivered','failed')),
  interrupted boolean NOT NULL,
  classification text CHECK (classification IN ('unknown','answered')),
  user_role text GENERATED ALWAYS AS ('user'::text) STORED,
  PRIMARY KEY (project_id, interview_id, answer_id),
  UNIQUE (project_id, interview_id, question_id),
  FOREIGN KEY (project_id, interview_id, question_id) REFERENCES handovr_m1.questions,
  FOREIGN KEY (project_id, interview_id, answer_id, user_role) REFERENCES handovr_m1.turns (project_id, interview_id, turn_id, role)
);

CREATE TABLE handovr_m1.discovery_completion (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  source_revision integer NOT NULL CHECK (source_revision >= 0),
  discovery_reason text CHECK (discovery_reason IN ('caller_stop','caller_intent_unclear','duration_expired','request_budget','coverage_target','failure_budget','questions_exhausted')),
  assessment jsonb CHECK (jsonb_typeof(assessment) = 'object' AND pg_column_size(assessment) <= 131072),
  termination_event text CHECK (termination_event IN ('provider_callback','disconnect','timeout','silence','budget','discovery','withdraw','error','shutdown')),
  assessed_at timestamptz,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (project_id, interview_id),
  FOREIGN KEY (project_id, interview_id) REFERENCES handovr_m1.interviews,
  CHECK ((assessment IS NULL) = (assessed_at IS NULL))
);

CREATE TABLE handovr_m1.discovery_events (
  event_id uuid PRIMARY KEY,
  project_id text NOT NULL,
  interview_id text NOT NULL,
  turn_id text NOT NULL,
  trace_id uuid NOT NULL,
  stage text NOT NULL CHECK (char_length(stage) BETWEEN 1 AND 48),
  elapsed_ms double precision CHECK (elapsed_ms >= 0),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (project_id, interview_id, turn_id) REFERENCES handovr_m1.turns,
  CHECK (elapsed_ms IS NULL OR elapsed_ms < 'Infinity'::double precision)
);
CREATE INDEX discovery_events_scope ON handovr_m1.discovery_events (project_id, interview_id, recorded_at);

CREATE TABLE handovr_m1.discovery_usage (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  operation_key text NOT NULL,
  provider text NOT NULL CHECK (provider = 'openai'),
  model_id text NOT NULL CHECK (char_length(model_id) BETWEEN 1 AND 120),
  prompt_version text NOT NULL CHECK (char_length(prompt_version) BETWEEN 1 AND 120),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  outcome text CHECK (outcome IN ('ok','timeout','invalid_output','rate_limit','provider_unavailable','cancelled')),
  input_tokens integer CHECK (input_tokens >= 0),
  output_tokens integer CHECK (output_tokens >= 0),
  estimated_micro_usd double precision CHECK (estimated_micro_usd >= 0 AND estimated_micro_usd < 'Infinity'::double precision),
  PRIMARY KEY (project_id, interview_id, operation_key),
  FOREIGN KEY (project_id, interview_id, operation_key) REFERENCES handovr_m1.discovery_operations
);
