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

A granted terminal interview with eligible SME evidence can produce a draft even with unresolved knowledge. The initial-generation identity is scoped by project, interview, discovery revision and review revision. A pending job can advance its evidence sequence during the five-second drain window. Once the window ends, the lease and generation snapshot use the sealed sequence. A successful late drain can create the handoff if the callback closed before any evidence committed. Withdrawn, declined and empty interviews are ineligible.

Before any artifacts have committed, review cancels obsolete pending or leased jobs and advances the same interview to exactly one replacement for the new review revision. A replacement keeps the original drain cutoff and records its predecessor. Failed jobs remain terminal for their original source. Authorized review of that source can create a new eligible version.

Once an artifact batch has committed, review preserves previous versions, marks affected artifacts stale and records an `awaiting_authorization` regeneration requirement. The scoped `listRegenerationRequirements` method exposes the source identity and previous successful job. Later review supersedes that requirement and withdrawal marks it withdrawn. Future M4/M5 authorization can use this record. No worker starts automatically from a requirement.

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

`loadInput` takes the interview and job locks, checks the lease and reads the canonical consent, actual lifecycle outcome, sealed SME transcript, discovery revision and review revision. A missing dependency or inconsistent source sequence produces `invalid_source`. The returned collections have distinct uses.

| Input                                                               | How M4 consumes it                                                                                                                                   |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claims`                                                            | These are the only eligible claim candidates for factual artifact dependencies. Draft and approved status remain distinct.                           |
| `historicalDependencies`                                            | Rejected, superseded, clarification-required and evidence-ineligible claims explain history. Their statements are historical context only.           |
| `gaps`                                                              | Preserve original status and current resolution eligibility. Reassess a historical resolution when any recorded support is ineligible.               |
| `contradictions`                                                    | Preserve the disagreement and qualify each competing claim. A review that removes support does not resolve the disagreement.                         |
| `historicalDiscovery`, `historicalCoverage`, `historicalCompletion` | Preserve the recorded interview assessment. Dimension assessments cite SME turns directly. These fields do not measure current generation readiness. |
| `generationLimitations`                                             | Surface unavailable or unapproved knowledge, gaps and unresolved disagreement separately from historical completeness.                               |

M4 supplies generation and semantic validation. Its application prepares canonical draft artifacts with scoped eligible claim revision dependencies. Historical dependencies add no factual admission authority.

`complete` rechecks the current lease and evidence, validates artifact admission, and records artifact rows, their dependencies and job completion in one transaction. Identical completion with the original lease and key returns the same result without publishing another version. Scoped kind/version and job/kind uniqueness protect fixtures and future outputs. Claim review is separate from generation and marks affected artifacts stale atomically. Explicit regeneration remains a later authorized operation. The existing bearer-protected M1 dispatch endpoint still handles its own fixture jobs. There is no M4 dispatch schedule in this change.
