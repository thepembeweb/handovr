# ADR 006 · Evidence-linked knowledge artifact generation

M4 starts from the qualified M3 PostgreSQL snapshot. A bounded OpenAI Responses request proposes the document, rules, workflow and graph. Application code builds the gap report and verbatim SME transcript and assigns scope, evidence, review state, IDs and versions. PostgreSQL revalidates authority and publishes the six outputs in the existing completion transaction.

Each dispatch leases one job and performs one synthesis request at most. With no eligible claims, the six outputs disclose the limitation and use empty applicable core structures. The same job table, attempt ledger and artifact history serve initial generation and authorized regeneration. Migration 006 adds invocation and authorization metadata to existing rows.

```mermaid
flowchart LR
  A[Sealed M3 snapshot] --> B[Bounded context]
  B --> C[Strict synthesis proposals]
  A --> D[Deterministic gaps and transcript]
  C --> E[Evidence and domain validation]
  D --> E
  E --> F[Canonical draft batch]
  F --> G[PostgreSQL fenced completion]
```

M4-R01 adds directional qualification, extractive rule support, opaque preparation with transactional reconstruction, and an absolute execution cutoff. The existing PostgreSQL tables and completion digest remain authoritative. [M4-R01 remediation](../acceptance/M4-R01-artifact-faithfulness-publication-integrity.md)

A valid reference identifies the cited claim and canonical SME turns. Semantic quality, caller experience and live latency require separate evidence. [M4 acceptance](../acceptance/M4-knowledge-artifact-generation.md)
