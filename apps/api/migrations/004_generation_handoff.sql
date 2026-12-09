
ALTER TABLE handovr_m1.interviews ADD COLUMN review_revision integer NOT NULL DEFAULT 0 CHECK (review_revision >= 0);

CREATE TABLE handovr_m1.generation_jobs (
  id text PRIMARY KEY,
  project_id text NOT NULL,
  interview_id text NOT NULL,
  idempotency_key text NOT NULL,
  source_revision integer NOT NULL CHECK (source_revision >= 0),
  source_review_revision integer NOT NULL CHECK (source_review_revision >= 0),
  source_sequence integer NOT NULL CHECK (source_sequence > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','leased','succeeded','failed','cancelled')),
  attempt integer NOT NULL DEFAULT 0 CHECK (attempt BETWEEN 0 AND 3),
  available_at timestamptz NOT NULL,
  lease_token text UNIQUE,
  lease_owner text,
  lease_until timestamptz,
  completion_key text,
  completion_hash text CHECK (completion_hash ~ '^[0-9a-f]{64}$'),
  failure text CHECK (failure IN ('retryable','permanent','lease_expired','withdrawn','source_changed')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  completed_at timestamptz,
  UNIQUE (project_id, interview_id, id),
  UNIQUE (project_id, interview_id, idempotency_key),
  FOREIGN KEY (project_id, interview_id) REFERENCES handovr_m1.interviews,
  CHECK ((status = 'leased') = (lease_owner IS NOT NULL AND lease_until IS NOT NULL)),
  CHECK (status NOT IN ('leased','succeeded') OR lease_token IS NOT NULL),
  CHECK ((status IN ('succeeded','failed','cancelled')) = (completed_at IS NOT NULL)),
  CHECK ((status = 'succeeded') = (completion_key IS NOT NULL AND completion_hash IS NOT NULL))
);
CREATE INDEX generation_job_ready ON handovr_m1.generation_jobs (available_at, id)
  WHERE status IN ('pending','leased');

CREATE TABLE handovr_m1.generation_job_attempts (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  job_id text NOT NULL,
  attempt integer NOT NULL CHECK (attempt BETWEEN 1 AND 3),
  lease_token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (project_id, interview_id, job_id, attempt),
  FOREIGN KEY (project_id, interview_id, job_id) REFERENCES handovr_m1.generation_jobs (project_id, interview_id, id)
);

CREATE TABLE handovr_m1.artifacts (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  id text NOT NULL,
  job_id text NOT NULL,
  kind text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  status text NOT NULL CHECK (status IN ('draft','reviewed','rejected','stale')),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 1048576),
  PRIMARY KEY (project_id, interview_id, id),
  UNIQUE (project_id, interview_id, kind, version),
  UNIQUE (project_id, interview_id, job_id, kind),
  FOREIGN KEY (project_id, interview_id, job_id) REFERENCES handovr_m1.generation_jobs (project_id, interview_id, id),
  CHECK (payload->>'id' IS NOT DISTINCT FROM id),
  CHECK (payload->>'projectId' IS NOT DISTINCT FROM project_id),
  CHECK (payload->>'interviewId' IS NOT DISTINCT FROM interview_id)
);

CREATE TABLE handovr_m1.artifact_claims (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  artifact_id text NOT NULL,
  claim_id text NOT NULL,
  claim_revision integer NOT NULL CHECK (claim_revision >= 0),
  PRIMARY KEY (project_id, interview_id, artifact_id, claim_id),
  FOREIGN KEY (project_id, interview_id, artifact_id) REFERENCES handovr_m1.artifacts,
  FOREIGN KEY (project_id, interview_id, claim_id) REFERENCES handovr_m1.claims
);
CREATE INDEX artifact_claims_by_claim ON handovr_m1.artifact_claims (project_id, interview_id, claim_id);

CREATE TABLE handovr_m1.claim_reviews (
  project_id text NOT NULL,
  interview_id text NOT NULL,
  claim_id text NOT NULL,
  resulting_revision integer NOT NULL CHECK (resulting_revision > 0),
  reviewer_id text NOT NULL REFERENCES handovr_m1.users,
  audit jsonb NOT NULL CHECK (jsonb_typeof(audit) = 'object' AND pg_column_size(audit) <= 16384),
  previous_claim jsonb NOT NULL CHECK (jsonb_typeof(previous_claim) = 'object' AND pg_column_size(previous_claim) <= 65536),
  PRIMARY KEY (project_id, interview_id, claim_id, resulting_revision),
  FOREIGN KEY (project_id, interview_id, claim_id) REFERENCES handovr_m1.claims
);
