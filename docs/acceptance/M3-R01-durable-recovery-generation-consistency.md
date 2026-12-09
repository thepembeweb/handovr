# M3-R01 durable recovery and generation consistency

The reviewed and effective remediation baseline is `902102f1bdc36d44de9173f574a00863eef80719` on `m3-durable-postgresql-persistence`. The existing draft PR targets accepted main baseline `ff37189660a6dc4f8990c16e445bef90172a7c70`. Local and remote heads matched at the start of remediation. [Draft PR #6](https://github.com/thepembeweb/handovr/pull/6) · [Reviewed candidate CI](https://github.com/thepembeweb/handovr/actions/runs/48253228219)

## Finding traceability

| Finding     | Resolution                                                                                                                                                                           | Source                                                                       | Regression evidence                                                                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M3-001 · P1 | Review fences obsolete work and establishes a replacement before initial artifacts exist. Later review records an explicit regeneration requirement.                                 | `handoff.ts`, `review.ts`, `generation-jobs.ts`, migration 005               | Pending and leased replacement, review racing claim or completion, transactional rollback, late evidence, withdrawal and scoped deletion.                    |
| M3-002 · P1 | Leased input qualifies each dependency, preserves historical scores and assessments, and reports generation limitations.                                                             | `generation-qualification.ts`, `generation-jobs.ts`                          | Rejected and superseded claims, qualified resolved gaps and contradictions, approved and draft evidence, invalid missing dependencies and fixture admission. |
| M3-003 · P2 | Durable ownership, unresolved invocation, replay, finished decision and actual cancellation remain distinct. The current socket closes safely when continuation cannot be confirmed. | `durable-runtime.ts`, `voice-adapter.ts`, `socket.ts`, `postgres-adapter.ts` | Concurrent owners, unavailable reconciliation, confirmed replay, withdrawal, previously lost COMMIT acknowledgement and signed no-replay closure.            |
| M3-004 · P2 | The versioned decision records closure, completeness or a selected question and links to the assistant turn when persisted.                                                          | `decisions.ts`, `postgres-adapter.ts`, `handoff.ts`, migration 005           | Idempotent settlement, conflicting outcomes and stale tokens, caller control and distinct closure reasons, callback recovery and delivery state.             |
| M3-005 · P2 | Bounded allowlisted metadata preserves accepted M2 observations. Model-entry accounting is independent of supplementary trace writes.                                                | `telemetry.ts`, `discovery-graph.ts`, migration 005                          | Decision fields and zeroes, invalid and sensitive input rejection, stable event retry, cancelled accounting, injected trace failure and deletion.            |

The baseline focused run reproduced the stranded job and absent trace metadata on disposable PostgreSQL. All findings have implementation and regression coverage in this candidate. Independent source re-review remains pending.

## Review and source authority

```mermaid
flowchart LR
  R[Authorized claim review] --> T[Interview lock and review revision advance]
  T --> F[Fence stale job and preserve attempts]
  F --> C{Artifacts already committed?}
  C -->|No| J[Create one replacement for source revision]
  C -->|Yes| A[Mark affected artifacts stale and record regeneration requirement]
  J --> S[Seal eligible evidence at existing drain cutoff]
```

```mermaid
flowchart LR
  L[Current lease and sealed source] --> V[Validate scope and evidence]
  V --> E[Eligible claims with review status]
  V --> H[Historical dependencies with exclusion reasons]
  E --> Q[Qualify gap and contradiction references]
  H --> Q
  Q --> M[M4 source and generation limitations]
  D[Historical coverage and completeness] --> M
```

The source identity includes project, interview, discovery revision, review revision and the final eligible evidence sequence. The versioned job key is stable while the pending version fills in its sequence during the existing drain window. Worker reads, completion and review serialize under the interview lock. M4 receives only eligible factual claim candidates for artifact admission and separate historical context for disagreement and invalidated resolution. [M4 job and snapshot contract](../runbooks/m3-durable-jobs.md)

## Operation and speech authority

```mermaid
flowchart LR
  R[Reserve canonical turn] --> O{Ledger state}
  O -->|Acquired| G[Run accepted M2]
  O -->|Active owner| D[Suppress duplicate]
  O -->|Committed or finished| C[Recover result and decision]
  O -->|Unresolved| U[Reconcile original scoped identity]
  U --> C
  U -->|Unavailable| X[Close current operation safely]
  C --> S[Use recorded progress without replay]
```

```mermaid
sequenceDiagram
  participant G as M2 graph
  participant D as PostgreSQL
  participant R as Signed Relay runtime
  G->>D: Commit authoritative knowledge when applicable
  G->>D: Settle versioned canonical decision
  R->>D: Persist and link assistant turn under live authority
  R->>D: Recheck output fence
  R-->>R: Attempt transport submission
  R->>D: Record observed delivery state
  Note over D,R: Historical decision and transport outcome remain independently visible
```

A receipt stores decision metadata and its applicable discovery revision without speech wording. The linked assistant turn carries wording and delivery state. Uncertain COMMITs use the original operation identity. An unresolved operation never acquires a second model request. The bounded trace reader and usage rows support M5 investigation without a trace UI. [Recovery and trace runbook](../runbooks/m3-discovery-reconciliation.md)

## Validation and compatibility

Migration 005 is forward-only and preserves files 001–004. Fresh setup, upgrade from 001, 002 and the reviewed schema, transactional DDL rollback, concurrent migration and replay use disposable local PostgreSQL 17. The 004 upgrade fixture preserves the review audit and lease attempt and leaves historical control and trace metadata absent. The scoped runtime role can apply a turn and lacks schema DDL or migration-ledger writes. Authorized project deletion removes the new metadata and preserves unrelated projects.

The remediated integration scenario runs the accepted M2 graph with scripted responses, persists a question and its submitted turn, then records actual caller-stop completeness and observes an independent terminal callback. The original leased job is fenced on claim rejection or supersession. A replacement loads the qualified snapshot, preserves historical 30% coverage and completeness, rejects the old dependency and atomically completes a fixture artifact. An identical completion returns the same job without another version. A second database pool reads the canonical decisions, model entries, qualification, question intent and closure observations.

The first full run exposed a timing race in the historical signed resume test. The network frame can arrive before the pending delivery update commits. The test now waits for the same durable delivery assertion.

The local suite passed 446 tests, including 124 real PostgreSQL integrations and zero skips. This preserves the previous 420 tests and adds 26 PostgreSQL regressions. All 24 historical scripted scenarios passed. Frozen installation, formatting, lint, type checking, build, credential-free startup, public exports, Vercel packaging and both local packaged smokes were checked. Final exact-head CI is recorded on the draft PR.

## Live acceptance and downstream work

M1-LA-001 concurrent Relay corroboration, M1-LA-002 caller-perceived latency and M1-LA-004 live silence closure remain pending. The narrow M1-LA-003 billing exception and M1-LA-005 routing disposition remain in force. Real-model quality, semantic adjudication and the integrated live telephone interview remain pending. M4 supplies artifact synthesis and semantic validation. A frame can still be lost before durable admission. Recorded submission does not establish playback, and an expired model attempt can leave accounting unresolved.
