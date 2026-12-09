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

Reconciliation also returns decision metadata, when available, alongside a committed result or finished control operation. A reviewed-M3 operation may expose only its legacy outcome category. Delivery reflects the linked assistant turn if speech was persisted. Pending records submission and interruption remains separate. An active reservation owned by another invocation is a duplicate and keeps its current owner. A current unresolved or undelivered finished operation can end the call without repeating speech or model work. A recovered terminal decision keeps its reason and assessment while the authoritative transport state retains precedence.

The lost-acknowledgement regression uses real PostgreSQL and discards the successful driver COMMIT receipt. Concurrent readers agree on the result, and authoritative knowledge is applied once. A local signed Relay case verifies safe closure with a planted unresolved invocation and no new model call.

M5 can use the trusted scoped `readDiscoveryTrace` function for the latest 1–100 observations. It returns the stage, timing, ordinal, trace and operation identity and validated metadata. Read scoped `discovery_usage` alongside it to distinguish invocation reservation, observed model entry, returned tokens, estimated cost and unavailable usage. Neither record contains question wording, transcript, model prompts or provider error strings. Older traces have absent structured metadata.
