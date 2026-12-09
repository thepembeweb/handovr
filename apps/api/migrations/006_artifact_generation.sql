ALTER TABLE handovr_m1.generation_job_attempts
  ADD COLUMN artifact_worker boolean NOT NULL DEFAULT false,
  ADD COLUMN invocation_entered_at timestamptz,
  ADD COLUMN trace jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(trace) = 'object' AND octet_length(trace::text) <= 4096),
  ADD CHECK (invocation_entered_at IS NULL OR artifact_worker);

ALTER TABLE handovr_m1.generation_requirements
  DROP CONSTRAINT generation_requirements_status_check,
  ADD CHECK (status IN ('awaiting_authorization','authorized','superseded','withdrawn')),
  ADD COLUMN authorized_by text REFERENCES handovr_m1.users,
  ADD COLUMN authorized_at timestamptz,
  ADD COLUMN authorized_job_id text,
  ADD FOREIGN KEY (project_id, interview_id, authorized_job_id)
    REFERENCES handovr_m1.generation_jobs (project_id, interview_id, id),
  ADD CHECK (num_nonnulls(authorized_by, authorized_at, authorized_job_id) IN (0, 3)),
  ADD CHECK (status <> 'authorized' OR authorized_job_id IS NOT NULL);

CREATE INDEX generation_pending_dispatch ON handovr_m1.generation_jobs (available_at, id)
  WHERE status = 'pending';
CREATE INDEX generation_expired_dispatch ON handovr_m1.generation_jobs (lease_until, id)
  WHERE status = 'leased';
