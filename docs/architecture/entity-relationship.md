# Conceptual entity relationship

```mermaid
erDiagram
  users ||--o{ projects : creates
  projects ||--o{ participants : contains
  projects ||--o{ interviews : has
  participants ||--o{ interviews : joins
  interviews ||--o{ conversation_turns : records
  projects ||--o{ knowledge_claims : contains
  interviews ||--o{ knowledge_claims : supports
  knowledge_claims ||--o{ claim_evidence : has
  conversation_turns ||--o{ claim_evidence : sources
  projects ||--o{ discovery_states : tracks
  projects ||--o{ gaps : identifies
  projects ||--o{ contradictions : identifies
  projects ||--o{ artifacts : generates
  artifacts ||--o{ artifact_claims : cites
  knowledge_claims ||--o{ artifact_claims : cited_by
  artifacts ||--o{ review_events : reviewed
  projects ||--o{ jobs : executes
  projects ||--o{ usage_events : records
  jobs ||--o{ execution_events : emits
```

`artifact_claims` stores the claim revision captured at artifact generation.
Artifact versions are independent of claim revisions. Project and interview
scope must be enforced through relational keys, not only identifier format.
