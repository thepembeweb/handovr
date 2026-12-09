# M4 generation job lifecycle

```mermaid
sequenceDiagram
  participant D as Bounded dispatch
  participant P as PostgreSQL
  participant M as Synthesis adapter
  D->>P: Select and claim one available job
  D->>P: Load sealed input and reserve invocation entry
  D->>M: Run one bounded structured request
  D->>P: Check current lease during synthesis
  D->>P: Record redacted results and usage
  D->>P: Validate and atomically publish the batch
```

```mermaid
flowchart LR
  R[Review revision advances] --> F[Fence old lease]
  W[Consent withdrawn] --> F
  F --> C[Cancel provider work locally]
  F --> X[Reject stale publication]
  R --> N[Initial replacement or explicit requirement]
```

The attempt begins at claim. Durable invocation entry precedes adapter execution. After a crash before entry, a later lease may retry within the three-attempt ceiling. An expired entered invocation becomes terminal because provider usage may be unknown. Confirmed HTTP 429 responses may retry with one- and two-second backoffs. Invalid output and unknown transport outcomes are terminal. Provider-response and usage flags preserve uncertainty.

```mermaid
flowchart TD
  L[Interview and job locks] --> S[Check source, consent, lease and versions]
  S --> A[Insert six drafts and claim links]
  A --> C[Commit success and digest]
  C --> Q{Acknowledgement received}
  Q -->|Yes| D[Success]
  Q -->|Uncertain| R[Read original scoped completion identity]
  R -->|Committed| D
  R -->|Current lease and no commit| P[Replay the same prepared batch once]
  R -->|Unknown| U[Retain uncertainty]
```

The preparation module issues an opaque batch tied to the job and lease. Publication verifies the issued command and reconstructs its content from the current qualified source inside the PostgreSQL transaction. Comparing the reconstructed digest enforces IDs, draft statuses, versions, transcript text and order, gap qualifications, source readiness and exact claim evidence.

```mermaid
flowchart LR
  W[Worker and platform cutoff] --> P[Selection, claim and source load]
  P --> M[Provider cutoff before completion reserve]
  M --> C[Preparation and fenced completion]
  C --> R[Remaining-time reconciliation or replay]
  C --> T[Optional short telemetry window]
```

Each database operation uses the earlier absolute cutoff or its own local transaction cap. The provider monitor shares the cancellation signal and stops when synthesis returns. Admission is recorded before adapter entry, and the trace distinguishes the observed invocation count from an uncertain reservation. Supplementary telemetry runs after settlement with a 250 ms cap. The final response has a five-second margin against the packaged function limit.

The completion key binds the original lease and sorted canonical JSON digest. A lost acknowledgement triggers a scoped read and at most one same-content replay under the original lease. Review and withdrawal revoke obsolete authority. Redacted usage can survive lost authority. Withdrawal blocks artifact access and processing under the existing policy. Accepted M3 fixture subsets use an explicitly test-only entry point that cannot publish a production artifact-worker attempt.
