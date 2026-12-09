# M3 data model

Migration 003 extends the M1 schema with discovery and accounting. Migration 004 adds downstream jobs and review. Migration 005 adds decision receipts, trace metadata and review-aware generation. Every new interview-owned table carries project and interview scope.

| Records                                                                 | Responsibility and integrity                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `projects`, `participants`, `users`                                     | Reuse the M1 identity rows. Add an optional explicit project objective, creator, revision and participant details. Newly populated details follow the project and participant contracts.                                                                              |
| `interviews`, `calls`, `turns`                                          | Reuse canonical admission, consent and withdrawal audit, provider identities, lifecycle, deadlines and final evidence. Add the per-interview runtime marker and independent review revision.                                                                          |
| `discovery_states`, `discovery_assessment_evidence`                     | One current profile snapshot and independent revision per interview. SME-only scoped references support dimension assessments.                                                                                                                                        |
| `claims`, `claim_evidence`                                              | Scoped claim identities, draft/review state, supersession and unique SME-only sources.                                                                                                                                                                                |
| `gaps`, `gap_claims`, `contradictions`, `contradiction_claims`          | Persist open and resolved needs and competing accounts. Partial unique indexes use normalized objective or claim-set digests. Scoped links bind referenced claims.                                                                                                    |
| `discovery_operations`                                                  | Unique scoped turn and key. Binds session and lifecycle revision to lease, execution, canonical knowledge result and versioned action. A scoped foreign key links any persisted speech turn.                                                                          |
| `questions`, `question_answers`                                         | Canonical assistant and SME roles. One answer per question and one preceding question per answer. The answer keeps its observed delivery and interruption context.                                                                                                    |
| `discovery_completion`                                                  | One closure snapshot with the discovery revision, assessment and graph reason. Terminal event and lifecycle termination retain their independent meanings.                                                                                                            |
| `generation_jobs`, `generation_job_attempts`, `generation_requirements` | One initial or replacement job per scoped discovery and review revision. Sealed evidence sequence, scoped replacement link and distinct lease tokens across attempts. Post-generation requirements await authorization. The existing `jobs` table serves M1 fixtures. |
| `artifacts`, `artifact_claims`, `claim_reviews`                         | Scoped artifact versions, claim revision dependencies, preserved content and audit snapshots.                                                                                                                                                                         |
| `discovery_events`, `discovery_usage`                                   | Scoped, redacted stage and accounting records. A trace and ordinal identify a retried observation. Legacy events have absent metadata. No transcript or model payload.                                                                                                |

```mermaid
erDiagram
  USERS ||--o{ PROJECTS : creates
  PROJECTS ||--o{ PARTICIPANTS : scopes
  PARTICIPANTS ||--o{ INTERVIEWS : participates
  CALLS ||--o| INTERVIEWS : binds
  INTERVIEWS ||--o{ TURNS : retains
  TURNS ||--o| DISCOVERY_OPERATIONS : processes
  INTERVIEWS ||--o| DISCOVERY_STATES : owns
  DISCOVERY_STATES ||--o{ DISCOVERY_ASSESSMENT_EVIDENCE : cites
  TURNS ||--o{ DISCOVERY_ASSESSMENT_EVIDENCE : supports
  INTERVIEWS ||--o{ CLAIMS : extracts
  CLAIMS ||--o{ CLAIM_EVIDENCE : cites
  TURNS ||--o{ CLAIM_EVIDENCE : supports
  INTERVIEWS ||--o{ GAPS : tracks
  GAPS ||--o{ GAP_CLAIMS : relates
  CLAIMS ||--o{ GAP_CLAIMS : supports
  INTERVIEWS ||--o{ CONTRADICTIONS : tracks
  CONTRADICTIONS ||--o{ CONTRADICTION_CLAIMS : relates
  CLAIMS ||--o{ CONTRADICTION_CLAIMS : competes
  TURNS ||--o| QUESTIONS : "stores assistant wording"
  QUESTIONS ||--o| QUESTION_ANSWERS : qualifies
  TURNS ||--o| QUESTION_ANSWERS : "supplies answer"
  INTERVIEWS ||--o| DISCOVERY_COMPLETION : closes
  INTERVIEWS ||--o{ GENERATION_JOBS : hands_off
  GENERATION_JOBS ||--o{ GENERATION_JOB_ATTEMPTS : leases
  GENERATION_JOBS ||--o{ ARTIFACTS : commits
  ARTIFACTS ||--o{ ARTIFACT_CLAIMS : depends
  CLAIMS ||--o{ ARTIFACT_CLAIMS : supports
  CLAIMS ||--o{ CLAIM_REVIEWS : audits
```

## Retention and deletion

The explicit deletion boundary accepts a trusted knowledge manager context, scoped project ID and expected project revision. It rejects live admissions and deletes only that project in a bounded transaction. It removes interview data, call bindings, evidence, question text, knowledge and operation-result JSON, decisions, job and replacement history, regeneration requirements, artifacts, traces and review audit rows. Shared administrative identity references and unrelated M1 fixture jobs survive. There is no public deletion endpoint or timed cleanup. The specifications give no retention period or mandate to retain de-identified billing or review records. Backup expiration, physical erasure and any required legal retention need an owner policy before a production deletion procedure.
