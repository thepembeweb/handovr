# M3 transactions and recovery

## Live turn application

The M1 transaction wrapper bounds checkout, transaction and commit using one monotonic budget. Its transaction-local statement, lock and idle timeouts do not leak through the pool. PostgreSQL 17 additionally enforces total transaction time. M3 locks the matching call, then its interview. Under that authority lock all live evidence writes, discovery revisions and terminal callbacks serialize. Review and generation operations lock the interview before touching their subordinate rows and never acquire a call lock after the interview.

```mermaid
sequenceDiagram
  participant W as Signed voice runtime
  participant D as PostgreSQL
  participant G as M2 graph
  participant M as Model
  W->>D: Admit final SME evidence
  W->>D: Reserve canonical operation
  G->>D: Read scoped state under authority locks
  D-->>G: Snapshot, release connection
  G->>D: Fence and record invocation
  G->>M: Run bounded structured analysis
  M-->>G: Proposed changes
  G->>G: Qualify and issue opaque command
  G->>D: Recheck consent, evidence, revisions, ownership and deadline
  D->>D: Commit knowledge and operation result
  D-->>W: Confirmed result or uncertainty
```

The lifecycle revision fences M1 binding and closure. Discovery advances its own revision. Claim and gap revision comparisons protect the entities used in the opaque command. Review uses an independent interview-level source revision for generation and a claim revision for concurrent edits. Artifact versions are unique per scoped kind. Newer admitted SME evidence fences a stale live operation, and the socket's abort signal fences local interruption or shutdown before COMMIT is submitted.

## Operation identity and commit acknowledgement

The scoped canonical provider event is the operation key, and its canonical turn is also unique in the ledger. An unstarted reservation can be reclaimed after its bounded lease. The old token loses authority. Once a model attempt is durably started, unattended takeover is disabled, even if its lease expires. Model accounting can remain unresolved if the function dies before a result arrives. The knowledge result and the subsequent canonical action are distinct durability boundaries. The action records its discovery revision, reason, optional question metadata and optional closure assessment. It links to the assistant turn when that turn commits. A previously confirmed action can be reconciled from a different instance without rerunning model work.

```mermaid
sequenceDiagram
  participant A as Applying invocation
  participant D as PostgreSQL
  participant B as Reconciling invocation
  A->>D: COMMIT knowledge and receipt
  D--xA: Commit acknowledgement lost
  A-->>B: Commit unconfirmed, retain original identity
  B->>D: Take scoped call read lock
  D-->>B: Committed, absent, reserved, unresolved or conflict
  Note over A,B: Reconciled commits emit no duplicate speech
```

Pre-commit failures roll back the entire mutation. If cancellation is observed after confirmed commit, knowledge remains visible and stale speech is suppressed. If acknowledgement is lost, reconciliation queries the original project, interview, session, operation key, turn and lifecycle revision. A conflicting receipt fails. An unavailable read leaves uncertainty explicit. A valid live owner suppresses duplicate handling. An unresolved current operation or a finished operation with no submitted speech closes safely without replay. Recovery can read a historical action after authority loss while the live path continues to enforce consent, deadline and generation fences. [Operations runbook](../runbooks/m3-discovery-reconciliation.md)

## Withdrawal and closure

```mermaid
flowchart TD
  A[Live turn and withdrawal acquire call then interview] --> W{Which transaction commits first?}
  W -->|Withdrawal| R[Reject the pending turn application]
  W -->|Turn application| K[Retain historically committed knowledge]
  K --> P[Withdraw and revoke generation authority]
  R --> P
  P --> B[Preserve original consent and winning terminal state]
```

A signed callback can recover a committed closure receipt from the latest compatible SME operation. It preserves the winning transport outcome and the assessment stays absent when no decision was committed. Callbacks do not reopen terminal interviews. Ordinary closure allows only the existing bounded receipt drain. Withdrawal blocks subsequent processing and cancels eligible pending or leased generation work. Recorded speech submission is best effort and playback remains unknown.
