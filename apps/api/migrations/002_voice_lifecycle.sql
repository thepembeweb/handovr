ALTER TABLE handovr_m1.calls ADD COLUMN closed_at timestamptz;

ALTER TABLE handovr_m1.interviews
  ADD COLUMN consent_step uuid,
  ADD COLUMN consent_decision text,
  ADD COLUMN consent_decision_version text,
  ADD COLUMN withdrawn_at timestamptz,
  ADD COLUMN withdrawal_event_id text,
  ADD COLUMN withdrawal_session_sid text,
  ADD COLUMN withdrawal_disclosure_version text,
  ADD CONSTRAINT voice_consent_decision_complete CHECK (
    (consent_step IS NULL AND consent_decision IS NULL AND consent_decision_version IS NULL)
    OR (call_sid IS NOT NULL AND consent_step IS NOT NULL AND consent_decision IS NOT NULL
        AND consent_decision IN ('accept', 'decline') AND consent_decision_version IS NOT NULL)
  ),
  ADD CONSTRAINT voice_withdrawal_complete CHECK (
    (withdrawn_at IS NULL AND withdrawal_event_id IS NULL AND withdrawal_session_sid IS NULL
        AND withdrawal_disclosure_version IS NULL)
    OR (withdrawn_at IS NOT NULL AND withdrawal_event_id IS NOT NULL
        AND withdrawal_session_sid IS NOT NULL AND withdrawal_session_sid IS NOT DISTINCT FROM session_sid
        AND withdrawal_disclosure_version IS NOT NULL AND state->>'consentStatus' IS NOT DISTINCT FROM 'withdrawn')
  );
