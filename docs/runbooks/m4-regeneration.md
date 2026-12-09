# M4 authorized regeneration

A claim review changes the source revision, cancels obsolete work and marks dependent artifacts stale. An earlier successful publication causes the review to create a requirement. Only a trusted manager authorized for the project can turn the requirement into a job.

```mermaid
flowchart LR
  R[Claim review commits] --> S[Stale artifacts and new requirement]
  A[Authenticated knowledge manager] --> V[Validate scope and exact requirement]
  S --> V
  V --> J[Atomically authorize one new job]
  J --> D[Bounded dispatch]
  D --> H[New versions and retained history]
```

Pass the exact discovery revision, review revision, sealed sequence and previous job from `listRegenerationRequirements` to `authorizeRegeneration`. The trusted server supplies the authenticated actor. The operation locks the interview and rechecks consent, source readiness and any active job. The same current authorization returns the same job ID. Later reviews supersede obsolete requirements and require a new authorization.

Regeneration issues new preparation authority from the current job and qualified snapshot. The completion transaction reconstructs the batch before publishing the next versions. The latest successful version is available through artifact history. Failure preserves earlier versions and records redacted execution state. Withdrawal revokes eligibility.
