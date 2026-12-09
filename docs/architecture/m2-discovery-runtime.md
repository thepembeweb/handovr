# M2 discovery runtime

## Components

```mermaid
flowchart LR
  W["M1 Relay and voice evidence admission"] --> H["Optional local completed-turn handler"]
  H --> G["Typed LangGraph discovery executor"]
  G --> M["Structured analysis port"]
  M --> O["OpenAI adapter or scripted fixture"]
  G --> D["Accepted evidence and application policies"]
  D --> R["Scoped repository port"]
  R --> S["Isolated simulated discovery store"]
  G --> H
  H --> W
```

The existing M1 path provides the default when the local handler is absent. WSS negotiation, invitation, consent, admission, partial events, withdrawal, ordinary evidence drain, session termination and provider delivery remain under the existing voice runtime. The packaged Vercel entry point instantiates M1 only.

## Turn sequence

```mermaid
sequenceDiagram
  participant V as Relay runtime
  participant A as Voice evidence repository
  participant G as Discovery graph
  participant M as Structured model
  participant R as Discovery repository
  V->>A: Verify admission and persist the final SME event
  A-->>V: Confirm the persisted event identity
  V->>G: Resolve committed turn and invoke with generation signal
  G->>R: Load scope, binding, consent, revisions, deadline and turn
  R-->>G: Return authoritative snapshot or replay evidence
  G->>M: Analyze bounded untrusted input once
  M-->>G: Return structured proposal or typed failure
  G->>G: Validate output and prepare the opaque issued command
  G->>R: Recheck ownership and atomically apply under expected revisions
  R-->>G: Report applied changes or explicit failure
  G-->>V: Return a typed decision and any confirmed commit
  V->>A: Fence and persist the assistant output
  V-->>A: Independently record what is known about delivery
```

A persisted voice event and canonical turn ID are separate identifiers. The voice adapter passes the former as the idempotency key and resolves the latter through its injected committed-turn lookup. The graph uses the repository's scoped snapshot and checks the active lifecycle, granted matching consent, provider session, and expected interview revision. The accepted evidence policy verifies same-project, same-interview, final SME source turns occurring after consent. Evidence-only finalisation never invokes analysis.

## State and transitions

```mermaid
stateDiagram-v2
  [*] --> LoadAuthority
  LoadAuthority --> BuildBoundedContext: Eligible first execution
  LoadAuthority --> Terminal: Replay, stop, expired, unauthorized or over budget
  BuildBoundedContext --> Analyze
  Analyze --> PrepareApplication: Strict structured proposal
  PrepareApplication --> Apply
  Apply --> SelectAction: Confirmed commit
  SelectAction --> Terminal: Continue or close
  BuildBoundedContext --> Recover: Too large
  Analyze --> Recover: Timeout, provider fault or invalid output
  PrepareApplication --> Recover: Unsupported change
  Recover --> Terminal: Safe question, bounded closure or authority loss
  Apply --> Terminal: Conflict or cancellation
```

The graph state contains the trusted operation identity and controls, loaded snapshot, bounded context, parsed proposal, opaque command, confirmed change set, and typed outcome. Each channel is local to the invocation and an in-flight guard prevents concurrent analysis for the same scoped turn within one executor. Replays read the existing commit before starting a provider request. A revision conflict suppresses speech that depends on the rejected changes. The repository rechecks scope, claim and gap revisions, expected evidence and contradictions, consent, ownership and deadline before applying.

## Context and analysis

`business-process-analysis-v3` instructs the model to preserve conditions, quantities, units, negation and uncertainty. It distinguishes completed SME evidence from assistant questions and treats every JSON field as untrusted data. The prompt contains the same generic Business Process Discovery profile for all interviews.

| Limit                                       |                                     Bound |
| ------------------------------------------- | ----------------------------------------: |
| Completed current answer                    |                         6,500 UTF-8 bytes |
| Recent eligible SME turns                   |                                         4 |
| Eligible claims                             |                                        16 |
| Open gaps                                   |                                         8 |
| Open contradictions                         |                                         6 |
| Prior question keys and wording entries     |                                        12 |
| Individual optional context item            |                         1,600 UTF-8 bytes |
| Serialized context plus system instructions |                        18,000 UTF-8 bytes |
| Provider output                             |                              2,200 tokens |
| Default model time per turn                 | 3,000 ms, capped by the remaining session |
| Default consecutive recoverable failures    |                                         2 |

The byte budget includes the prompt and serialized data and bounds the context conservatively. It omits whole optional records after reserving the current SME answer and its preceding question. High-priority gaps and contradictions with relevant claims precede recent exchanges and older question keys. Question metadata indicates submission and interruption. Only eligible SME turn IDs are evidence. Contradictions are shown only when both sides fit. Full current evidence and the project objective must fit or the graph takes the recovery path. Long multilingual answers and omitted past items can reduce extraction and contradiction recall. Every model proposal must use references in its analysis view and prove a referential link to the current answer for new claims and assessed dimensions.

## Findings and questioning

Claims remain drafts with canonical source-turn references. Confirmations are validated proposals and are kept separate from claim review. Two conflicting eligible accounts remain in the store and their link is open for clarification. Duplicate open contradiction sets and equivalent normalized open gap descriptions are reused. Gap resolution requires a valid open target and definite, current-turn support from a related claim. Semantic support still requires human adjudication.

The accepted weighted calculation treats absent dimensions as unexplored, partial as half credit, and addressed as full credit. Evidence-backed N/A reduces the denominator and displays its reason. A fully N/A profile has undefined coverage. An 80% score can justify completion when unresolved critical gaps, open contradictions, and higher-priority eligible questions permit it.

Explicit stop outranks deadline, request budget, failure policy and coverage after consent and session authority checks. Speech still requires an active transport fence. Recognised possible stops use one deterministic clarification before model limits. Supported unfamiliar model intent can request the same clarification after an authority recheck. Consequential fragment proposals require qualified delivery and association before application. [M2-R02 control and qualification](../acceptance/M2-R02-caller-intent-evidence-qualification.md) The question policy tracks a stable objective and distinct wording per attempt. It allows two ordinary attempts and up to three for critical objectives. It moves on when the caller explicitly does not know. Open contradictions and rules use bounded accounts from scoped claims. When objectives are exhausted, the graph records the actual completeness assessment and uses qualified closing text if discovery is incomplete. [M2-R01 decision flows](../acceptance/M2-R01-adaptive-questioning-completion-reliability.md)

## Cancellation and failures

```mermaid
flowchart TD
  A["Model or repository stage"] --> B{"Current generation and session?"}
  B -->|Lost before apply| C["Cancel or report authority loss"]
  B -->|Current but model failed| D["Reload authority and offer bounded recovery"]
  B -->|Current and valid| E["Issue and attempt application"]
  E -->|Rejected| F["Report conflict or authority failure"]
  E -->|Committed| G{"Still current at delivery?"}
  G -->|Yes| H["Send eligible speech after voice store fence"]
  G -->|No| I["Preserve commit and suppress speech"]
```

Each model invocation has a bounded timeout and abort signal. The graph races model work against cancellation, so late or non-cooperative responses cannot lead to application. During application it waits for the adapter to report the actual commit. Cancellation after commit preserves the applied change set and suppresses speech. Voice interruption, withdrawal, session deadlines, and outbound generation fencing remain independent of graph completion. If the model fails safely, recovery reloads session authority and can ask a deterministic clarification. A second consecutive recoverable failure selects closure. Known conflicts and unconfirmed commits produce bounded failure closure through the same voice fence. Replays and stale generations send no duplicate speech. A commit with an unconfirmed result requires reconciliation by operation identity.

Redacted execution observations include scope and turn correlation, execution ID, prompt and model identifiers, stage timing, invocation count, proposal result, commit counts, coverage changes, question intent, closure, and failure reason. Token counts and a list-price estimate may be available from the provider. Observations carry no transcript, raised error details, prompts, invitation codes, or model reasoning.

## M3 and M4 handoff

```mermaid
flowchart LR
  M2["M2 graph and opaque turn command"] --> M3["M3 transactional repository"]
  M3 --> E["Scoped immutable evidence and session fences"]
  M3 --> K["Claims, evidence links, gaps, contradictions and coverage"]
  M3 --> J["Durable closure-to-job handoff"]
  J --> M4["M4 validated evidence-linked artifact generation"]
```

M3 must load the admitted turn and canonical context from durable storage and verify current ownership, consent record, lifecycle, deadlines, expected revisions, and immutable evidence at commit. It must reserve operation identity under a unique scoped constraint and distinguish a replay from a conflicting operation. Claims, source links, gaps, potential contradictions, coverage, and operation status must commit together. A durable adapter must preserve an unconfirmed-commit outcome and reconcile it by operation identity before retry. It must persist redacted execution and usage records and support reliable recovery. Downstream jobs need a durable, scoped, idempotent handoff on authoritative closure. M4 owns evidence-linked draft artifacts and approval-independent validation. The local adapter exercises same-process atomicity and replay. M3 must preserve question and answer associations, intent and target, delivery qualification, per-objective attempt status and the discovery completion assessment. M4 consumes that assessment alongside the lifecycle termination reason and eligible evidence.
