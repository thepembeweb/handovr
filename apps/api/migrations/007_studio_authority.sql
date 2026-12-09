CREATE TABLE handovr_m1.studio_credentials (
  user_id text PRIMARY KEY REFERENCES handovr_m1.users,
  username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9][a-z0-9._-]{2,63}$'),
  salt bytea NOT NULL CHECK (octet_length(salt) = 16),
  password_hash bytea NOT NULL CHECK (octet_length(password_hash) = 64)
);

CREATE TABLE handovr_m1.studio_sessions (
  token_digest bytea PRIMARY KEY CHECK (octet_length(token_digest) = 32),
  user_id text NOT NULL REFERENCES handovr_m1.studio_credentials ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX studio_sessions_expiry ON handovr_m1.studio_sessions (expires_at);
CREATE INDEX studio_sessions_user ON handovr_m1.studio_sessions (user_id);

CREATE TABLE handovr_m1.studio_login_limits (
  bucket text NOT NULL,
  window_start timestamptz NOT NULL,
  attempts integer NOT NULL CHECK (attempts BETWEEN 1 AND 60),
  PRIMARY KEY (bucket, window_start)
);
CREATE INDEX studio_login_limits_expiry ON handovr_m1.studio_login_limits (window_start);

CREATE INDEX studio_projects_creator ON handovr_m1.projects (creator_id, id);
CREATE INDEX studio_interviews_id ON handovr_m1.interviews (id);
CREATE INDEX studio_claims_id ON handovr_m1.claims (id);
CREATE INDEX studio_artifacts_id ON handovr_m1.artifacts (id);

ALTER TABLE handovr_m1.interviews ADD COLUMN studio_invitation_issued_at timestamptz;
