# ADR 005 · Durable PostgreSQL persistence

## Decision

Extend `handovr_m1` with forward migrations. The existing project, participant, interview, call and turn identities remain canonical. Legacy interviews may have voice evidence and no discovery record. Eligible new projects have an explicitly supplied objective. PostgreSQL owns discovery applications, provenance, question associations and generation leases.

Retain parameterized SQL and the M1 pool and transaction deadlines. Production uses the existing pooled TLS-verified Neon runtime URL. The operator uses a separately privileged direct connection and the existing migration advisory lock.

## Lock order

Live operations lock the call and then the scoped interview. Knowledge and source-revision changes serialize at the interview before they touch discovery, review or job rows. Jobs with worker authority acquire the interview before locking a job. A plain read can take a consistent PostgreSQL snapshot for reconciliation without holding an authority lock during model analysis.

## Boundaries

The M2 graph prepares an opaque command. The repository verifies the command, the current source evidence and all authority again before committing knowledge and a receipt together. The receipt is the reconciliation point if commit acknowledgement is lost.

A committed turn is the first durable receipt for an authenticated final Relay frame. Speech submission and playback remain external facts. M3 records the question before the output fence attempts submission. M4 receives scoped source data and a fenced job lease.

Migration 005 distinguishes the committed knowledge result from the subsequent canonical action and its linked assistant turn. The action receipt holds bounded metadata. The assistant turn carries any persisted speech. An old receipt confers no live generation authority.

Initial generation progresses through source revision identities after review. Completed artifacts remain historical, and post-generation review records a requirement for explicit future authorization. Generation qualifies historical dependencies while preserving the discovery assessment used at closure. [M3-R01 design and evidence](../acceptance/M3-R01-durable-recovery-generation-consistency.md)
