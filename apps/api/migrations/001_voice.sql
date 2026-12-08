CREATE SCHEMA handovr_m1;

CREATE TABLE handovr_m1.projects (
  id text PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE handovr_m1.participants (
  project_id text NOT NULL REFERENCES handovr_m1.projects,
  id text NOT NULL,
  PRIMARY KEY (project_id, id)
);

CREATE TABLE handovr_m1.calls (
  sid text PRIMARY KEY,
  trace_id uuid NOT NULL UNIQUE,
  step uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  closed boolean NOT NULL DEFAULT false,
  last_step uuid,
  call_seconds integer CHECK (call_seconds >= 0)
);

CREATE TABLE handovr_m1.interviews (
  project_id text NOT NULL,
  id text NOT NULL,
  participant_id text NOT NULL,
  invitation_id text NOT NULL UNIQUE,
  selector bytea NOT NULL UNIQUE CHECK (octet_length(selector) = 32),
  verifier bytea NOT NULL CHECK (octet_length(verifier) = 32),
  expires_at timestamptz NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts BETWEEN 0 AND 5),
  invitation_locked boolean NOT NULL DEFAULT false,
  call_sid text UNIQUE REFERENCES handovr_m1.calls,
  session_sid text UNIQUE,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'),
  live_until timestamptz,
  CHECK ((state->>'id') IS NOT DISTINCT FROM id),
  CHECK ((state->>'projectId') IS NOT DISTINCT FROM project_id),
  CHECK ((state->>'participantId') IS NOT DISTINCT FROM participant_id),
  PRIMARY KEY (project_id, id),
  FOREIGN KEY (project_id, participant_id) REFERENCES handovr_m1.participants,
  UNIQUE (project_id, id, session_sid),
  CHECK (session_sid IS NULL OR (call_sid IS NOT NULL AND live_until IS NOT NULL))
);

CREATE TABLE handovr_m1.turns (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  session_sid text NOT NULL,
  turn_id text NOT NULL,
  event_id text NOT NULL,
  sequence integer NOT NULL CHECK (sequence > 0),
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 6000),
  recorded_at timestamptz NOT NULL,
  delivery text CHECK (delivery IN ('generated', 'pending', 'partially_delivered', 'failed')),
  interrupted_at timestamptz,
  PRIMARY KEY (project_id, interview_id, turn_id),
  UNIQUE (session_sid, event_id),
  UNIQUE (project_id, interview_id, sequence),
  FOREIGN KEY (project_id, interview_id, session_sid)
    REFERENCES handovr_m1.interviews (project_id, id, session_sid),
  CHECK ((role = 'assistant') = (delivery IS NOT NULL))
);

CREATE TABLE handovr_m1.jobs (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempt integer NOT NULL DEFAULT 0 CHECK (attempt BETWEEN 0 AND 3),
  lease_token uuid UNIQUE,
  lease_until timestamptz,
  completed_at timestamptz,
  CHECK ((lease_token IS NULL) = (lease_until IS NULL))
);

CREATE TABLE handovr_m1.migrations (version integer PRIMARY KEY);
INSERT INTO handovr_m1.migrations VALUES (1);
