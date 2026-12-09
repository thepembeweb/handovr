# M3 durable PostgreSQL persistence

- Baseline `ff37189660a6dc4f8990c16e445bef90172a7c70` includes accepted M2 head `ea728eda8fcd500e73aa924151bc1b83599e08f8`. [Post-merge CI](https://github.com/thepembeweb/handovr/actions/runs/48247566497)
- Branch `m3-durable-postgresql-persistence`. The Codex-managed worktree uses this branch and the verified baseline.
- Forward migrations 003 and 004 extend `handovr_m1`. The earlier migration contents are preserved. [Architecture decision](../architecture/adr-005-durable-postgresql-persistence.md)

## M3-R01 follow-up

This report records the reviewed M3 baseline. [M3-R01 remediation evidence](M3-R01-durable-recovery-generation-consistency.md) covers generation replacement, qualified source snapshots, durable recovery, decision receipts and structured telemetry.

## Deterministic verification

The accepted baseline passed 390 tests with 68 PostgreSQL integrations and zero skips after validating the committed LF source. The M3 integration suite adds 30 real tests against disposable PostgreSQL 17. Fresh migration, upgrades from 001 and 002, concurrent execution, replay and DDL rollback preserve historical voice and dispatch data. A restricted role can run a scoped discovery transaction and cannot create tables or write the migration ledger.

| Scenario                                     | Observed result                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Scoped application and concurrent processing | One canonical receipt, revision and claim set. Forged commands, stale tokens, foreign scope, unknown turns and stale generations are rejected.                                                                                                                                                                                             |
| Evidence and knowledge                       | Scoped SME-only claim links persist. Gap resolution and competing accounts commit together. All-N/A coverage stays undefined.                                                                                                                                                                                                              |
| Withdrawal, lifecycle and deadlines          | Withdrawal, a terminal callback or expiry before application rejects the pending command. Evidence-only closure can preserve a final SME receipt and create a handoff without live analysis.                                                                                                                                               |
| Rollback and commit uncertainty              | Real SQL writes roll back on injected intermediate failure or pre-COMMIT cancellation. A committed transaction whose acknowledgement is discarded reconciles by the original operation, including with concurrent readers.                                                                                                                 |
| Durable questions and closure                | Interrupted and pending delivery remain qualified. Attempts survive a repository restart, and exhausting a critical objective at 100% coverage leaves discovery incomplete.                                                                                                                                                                |
| Jobs, review and retention                   | Duplicate terminal events leave one job. Expired leases are fenced. Two retries are bounded. Fixture artifact publication and completion are atomic and replay-safe. Claim correction preserves history, invalidates dependent artifacts and records audit. Project deletion removes the scoped receipts and leaves unrelated data intact. |
| Signed voice                                 | A scripted self-contained statement commits a draft claim. A pending-delivery “Yes” supplies no additional claim. Explicit caller stop uses no extra model invocation. Completeness and one generation job persist.                                                                                                                        |
| Vercel packaging                             | Separate local smoke paths exercise M1 and durable mode. Durable smoke uses a disposable PostgreSQL database and scripted OpenAI transport.                                                                                                                                                                                                |

Historical scripted groups passed 8/8 primary, 7/7 M2-R01, 7/7 M2-R02 and 2/2 transfer. The supplier simulation retained eight claims and 95% coverage with incomplete caller-stop closure. The PostgreSQL-backed cases exercise selected accepted behaviors, including sourced application, delivery qualification, attempt limits and deterministic stopping. These runs do not measure real-model quality.

Local timing samples came from Windows, Node 22 and PostgreSQL 17 over loopback. The integration cases include pooled checkout and bounded transactions.

| Operation               | Samples | Median ms |
| ----------------------- | ------: | --------: |
| Authority load          |      21 |     15.17 |
| Reservation             |      21 |     10.64 |
| Application             |       6 |     26.68 |
| Reconciliation          |       1 |      9.61 |
| Question persistence    |       1 |     11.39 |
| Closure and job handoff |       1 |     11.35 |
| Job claim               |       2 |     14.84 |
| Job completion          |       2 |     18.73 |

The PR records exact-head CI and the source-review request. [Local validation procedure](../runbooks/m3-local-postgresql.md) · [M4 generation input and completion boundary](../runbooks/m3-durable-jobs.md)

## Outstanding acceptance

M1-LA-001 concurrent live Relay corroboration, M1-LA-002 caller-perceived latency and M1-LA-004 real silence closure remain open. M1-LA-003 keeps the narrow approved exact billing-allocation exception, and M1-LA-005 keeps the existing routing disposition. Real-model quality, semantic adjudication and integrated live discovery are pending. The live deployment and Neon acceptance database were outside the validation scope. M4 supplies artifact generation and semantic validation. Production retention periods and backup erasure remain policy decisions. [Owner-approved sequencing amendment](../../specs/04-implementation-roadmap.md#owner-approved-sequencing-amendment--2026-12-08-sast)
