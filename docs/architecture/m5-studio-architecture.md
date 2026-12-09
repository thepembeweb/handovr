# Handovr Studio architecture

```mermaid
flowchart LR
  B[React Studio] --> S[Fastify Studio API]
  S --> P[(Canonical PostgreSQL)]
  S --> R[Review, retention and regeneration repositories]
  R --> P
  V[Signed Relay transport] --> D[Durable discovery]
  D --> P
  W[Protected generation worker] --> P
```

The React shell provides Dashboard, Projects, Interviews, Artifacts, Review and Execution trace. The interview workspace links to overview, transcript, artifacts, claim review and trace. Browser paths identify project and interview. Query parameters preserve artifact kind and ID, publication batch, selected claim, source turn and trace attempt after a reload.

Browser reads validate API data with shared Zod contracts. Workspace navigation and form input are client state. Confirmed project, interview and publication state are displayed from PostgreSQL. Each detail view loads its own bounded data. Graph code loads with its artifact tab. Refresh reads the current server state, including pending or terminal status.

```mermaid
flowchart LR
  A[Sign in] --> P[Create project and add SME]
  P --> I[Create interview and issue code]
  I --> C[Consent and discovery]
  C --> D[Inspect claims, gaps and transcript]
  D --> B[Inspect six artifact versions]
  B --> R[Review original evidence]
  R --> S[Observe stale artifacts]
  S --> G[Authorize regeneration]
  G --> T[Inspect new versions and trace]
```

Studio uses the canonical M1 data model. Migration 007 adds credentials, sessions and login limits, indexes for ID-based scoped reads, and an issuance timestamp. The accepted voice verifier produces the one-time code. A locked, expired placeholder has no usable invitation until the authorized issuance commits. The issuance returns the raw code once and canonical metadata surfaces its status. Reissue rotates the invitation ID and verifier on an eligible unconsumed interview using its expected revision.

A completed interview can have incomplete historical discovery and a pending generation job. Artifacts show their source revisions, limitations, review status and version independently. Historical coverage measures discovery progress. Consent withdrawal blocks source, artifact and trace access. Scoped deletion serializes against the accepted lifecycle and removes only the authorized project's retained data.

```mermaid
flowchart LR
  I[Terminal consented interview] --> J[Durable generation job]
  J --> A[Leased attempt]
  A -->|Verified commit| P[Published draft versions]
  A -->|Confirmed failure| F[Failure or bounded retry]
  A -->|Unconfirmed acknowledgement| U[Publication uncertain]
  P -->|Claim revision changes| S[Stale artifacts]
  S --> R[Explicit authorization]
  R --> J
```

Vercel Build Output packages Studio HTTP routes with a short invocation limit. The known browser route families fall back to the Vite entry. Existing voice and internal dispatch function routes retain their own bundles and limits.
