# Handovr architecture

```mermaid
flowchart LR
    SME["SME on telephone"] <-->|Speech| Twilio["Twilio Conversation Relay"]
    Twilio <-->|Signed HTTP and WebSocket| Voice["Fastify voice entry point"]
    Voice --> Discovery["LangGraph discovery and domain policies"]
    Discovery <-->|Structured turn proposals| Model["OpenAI workload adapters"]
    Discovery --> DB[("Neon PostgreSQL")]
    DB --> Worker["Protected bounded artifact dispatch"]
    Worker <-->|Structured artifact proposals| Model
    Worker --> DB
    Reviewer["Knowledge Manager"] --> Studio["React Studio"]
    Studio <-->|Authenticated REST| API["Fastify Studio API"]
    API <--> DB
```

## Interview and discovery

Signed HTTP admission verifies the configured ingress and atomically consumes an eligible, scoped invitation. The consent decision is recorded before discovery. The authenticated Relay connection binds to the admitted call. Final SME turns are persisted before analysis. Finalization, consent refusal and withdrawal, disconnect, deadline, silence, and explicit caller stop follow lifecycle policies. Duplicate or late events are fenced. Withdrawn consent stops work according to the retention and access rules. The application stores text evidence and does not persist audio. [Voice lifecycle](interview-lifecycle.md) · [Voice ADR](adr-002-voice-integration.md)

```mermaid
flowchart TD
    Turn["Persist eligible final SME turn"] --> Proposal["Model proposes claims, gaps, coverage and next turn"]
    Proposal --> Validation{"Schema, scope, evidence and revision checks"}
    Validation -->|Rejected| Recovery["Record failure or bounded recovery"]
    Validation -->|Valid| Tx["Recheck command preconditions in transaction"]
    Tx --> State["Apply durable claims and discovery state"]
    State --> Next{"Deterministic lifecycle and coverage"}
    Next -->|Continue| Question["One spoken follow-up"]
    Next -->|Close| Job["Durable artifact job when eligible"]
```

Models have no authority to write database rows or invoke arbitrary tools. A parsed proposal must refer to eligible completed SME turns and entities in the same project and interview. The repository consumes an application-issued command and rechecks preconditions, scope, revision, and authority in the write transaction. Unsupported references or preconditions fail closed. Contradictions remain visible as possible conflicts. Coverage measures discovery progress. A structurally valid reference can still fail to substantiate a statement, so a human reviewer checks semantic support. [Discovery runtime](m2-discovery-runtime.md) · [Transaction and recovery](m3-transaction-and-recovery.md)

Caller stop takes precedence. On the accepted durable path, a bounded reservation and settlement attempt can yield a model-informed assessment. If it fails or expires, finalization uses the accepted deterministic fallback for an eligible stop and fences late model work. The durable record retains the outcome and the original SME evidence. [Caller-stop evidence](../acceptance/M6-D-R01-durable-caller-stop-assessment-integrity.md)

## Artifacts and review

Closure can enqueue an idempotent generation job. An authenticated, bounded dispatcher invokes the worker. PostgreSQL leases, input revisions, and publication checks govern ownership and completion across invocations. The six outputs are the knowledge document, business rules, process workflow, knowledge graph, knowledge gap report, and interview summary, including the transcript when eligible turns are available. Handovr constructs the gap report and interview summary deterministically. Synthesis proposals pass artifact admission checks for scope, evidence, claim revision snapshots and publication eligibility. A failed, cancelled, superseded, or lease-lost attempt cannot replace the current publication. The app surfaces uncertainty where commit acknowledgement is ambiguous. Studio reviewers can navigate from artifact to claim revision to source turn, take review actions, and explicitly request regeneration. Changed inputs can make artifacts stale, and previous versions retain their original evidence snapshots. [Artifact validation](m4-evidence-and-validation.md) · [Generation lifecycle](m4-generation-job-lifecycle.md) · [Studio evidence navigation](m5-evidence-navigation.md)

## Deployment and evaluation boundary

The standard Vercel package includes the Studio and application entry points. The voice-only package is an ingress boundary for signed voice traffic and omits Studio and dispatch. Keep Studio and worker endpoints protected, with server-side origin/auth checks and an isolated PostgreSQL database for Preview. Runtime and migration connections have distinct roles. PostgreSQL is authoritative across invocations. Canary, routing, rollback and protection checks depend on the specific approved deployment. Local browser and worker checks use scripted transports. Prior staging acceptance and the remaining live and real-model gates are documented separately. [Deployment runbook](../runbooks/m6-deployment.md) · [Release readiness](../release/release-readiness-register.md)
