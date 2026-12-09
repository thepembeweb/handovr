# Evidence navigation and review

```mermaid
flowchart LR
  A[Artifact version and element] --> I[Canonical claim ID and revision]
  I --> H[Current claim or review audit snapshot]
  H --> T[Scoped SME turn IDs]
  T --> E[Verbatim eligible source]
  I --> L[Current review status]
```

Document sections, rules, nodes and edges retain their typed canonical references. The evidence panel retrieves the revision captured by the artifact. Older revisions come from the accepted review audit's previous-claim snapshot. The panel shows historical and current status, exact source text, source identity and any audit evidence available for the selected revision. The transcript link goes to the exact turn within the same interview. Transcript turns can also expose associated scoped claims.

The transcript for an earlier publication is selected by the canonical generation job ID. Historical coverage and support remain visible without promoting rejected or superseded claims to current evidence. Unknown workflow connections are rendered without direction. React renders stored strings as text. React Flow reads the validated typed nodes and edges and has an accessible content list.

```mermaid
sequenceDiagram
  participant K as Knowledge Manager
  participant S as Studio API
  participant P as PostgreSQL
  K->>S: Review exact claim revision
  S->>P: Canonical review and dependent invalidation
  P-->>S: Audit result and stale artifact IDs
  K->>S: Authorize exact regeneration requirement
  S->>P: Create or retrieve one durable job
  P-->>S: Job identity
```

The API sets reviewer and authorizer identities from authentication. A revision conflict preserves edits locally and requires an explicit reload and fresh decision. Review changes source eligibility and may make dependent artifacts stale. It does not request model work. Explicit regeneration creates a queued job and the protected worker processes it independently.
