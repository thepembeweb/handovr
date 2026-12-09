# Discovery reconciliation

Use the trusted scoped `DiscoveryTurnRequest` from the admitted final turn. Its event key, project, interview, session, canonical turn and lifecycle revision must match. `PostgresDiscoveryRepository.reconcile` acquires a shared lock on the bound call to observe a consistent result after the writer has released it.

| Result        | Meaning and action                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `committed`   | Preserve the canonical result. Suppress any speech replay.                                                                                        |
| `absent`      | The admitted turn has no operation. Only a currently eligible live generation may reserve it.                                                     |
| `reserved`    | No committed result or recorded invocation. The still-current owner can finish. An expired unstarted lease can be reclaimed under live authority. |
| `unresolved`  | A provider invocation may have started. Keep the receipt for review and accounting.                                                               |
| `finished`    | The operation completed without an authoritative change set. Its control or failure disposition remains in the ledger.                            |
| `conflict`    | The request does not match canonical scope or identity. Resolve the source identity before proceeding.                                            |
| `unavailable` | The database could not confirm the outcome. Keep the original identity for a later scoped read.                                                   |

`listUnapplied` returns bounded metadata about canonical turns without confirmed discovery and their current lifecycle and consent. It never starts analysis. Evidence-only shutdown can leave admitted turns unprocessed. A terminal interview stays terminal and withdrawal blocks processing. Recovery of old eligible data is a separate downstream operation under an approved policy.

The lost-acknowledgement regression uses real PostgreSQL and deliberately discards the successful driver COMMIT receipt. It verifies that two reconciliation readers agree and authoritative knowledge is applied once. It does not simulate provider delivery.
