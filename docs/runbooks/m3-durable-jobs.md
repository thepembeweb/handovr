# Durable generation jobs

## Closure handoff

```mermaid
sequenceDiagram
  participant V as Voice lifecycle writer
  participant D as PostgreSQL
  participant J as Later M4 invocation
  V->>D: Lock call then interview
  V->>D: Commit terminal state, discovery completion and eligible handoff
  opt Bounded M1 evidence drain
    V->>D: Preserve pre-closure SME evidence and advance unclaimed source sequence
  end
  J->>D: Claim job after drain window
  D-->>J: Fenced lease and scoped input
```

A granted terminal interview with eligible SME evidence can produce a draft even with unresolved knowledge. The first initial job is unique for its interview. The job opens after the existing five-second evidence window or immediately if that window is already over. The source sequence includes any eligible evidence that commits during the window. If the callback closed before any evidence committed, a successful late evidence drain can create the handoff. Withdrawn, declined and empty interviews are ineligible. A later withdrawal or claim revision cancels pending or leased generation and fences stale results.

```mermaid
stateDiagram-v2
  [*] --> Pending
  Pending --> Leased: atomic claim
  Leased --> Leased: expired and reclaimed with new token
  Leased --> Pending: retryable failure and budget remains
  Leased --> Succeeded: publish validated artifacts and finish
  Leased --> Failed: permanent or attempts exhausted
  Pending --> Cancelled: withdrawn or source changed
  Leased --> Cancelled: withdrawn or source changed
```

`PostgresGenerationJobs` is scoped to one project and interview. Give each worker a distinct lease token and a short expiry. The database clock controls availability and lease expiry. There are three total attempts, comprising the initial attempt and up to two retries. Confirmed retryable failures back off for one second, then two seconds. Expired leases can be reclaimed without extending the old token. An exhausted expired lease is marked failed during claim. Reusing a previous token fails, including after a lease has been released.

## M4 input and result

```mermaid
flowchart LR
  Terminal[Terminal interview with eligible evidence] --> Lease[Generation job and lease]
  Lease --> Input[Scoped generation input]
  Input --> M4[M4 generation and proposal validation]
  M4 --> Result[M3 artifact admission and atomic completion]
  Result --> Review[Claim review and stale dependency tracking]
```

`loadInput` returns the scoped project objective, interview identity, actual lifecycle outcome, canonical consent, completed SME transcript, eligible claims and their references, gaps, potential contradictions, discovery state, coverage, discovery closure assessment when available, source revisions, source sequence, job and current lease. It validates claim evidence again before returning data. M4 supplies generation and semantic validation. Its application prepares canonical draft artifact records with claim revision dependencies using the shared contracts.

`complete` rechecks the current lease and evidence, validates artifact admission, and records artifact rows, their dependencies and job completion in one transaction. Identical completion with the original lease and key returns the same result without publishing another version. Scoped kind/version and job/kind uniqueness protect fixtures and future outputs. Claim review is separate from generation and marks affected artifacts stale atomically. Explicit regeneration remains a later authorized operation. The existing bearer-protected M1 dispatch endpoint still handles its own fixture jobs. There is no M4 dispatch schedule in this change.
