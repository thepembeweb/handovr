# M3 persistence architecture

The signed Relay handler remains the only production writer of live voice evidence. PostgreSQL stores the accepted final SME turn before M2 runs. The production adapter loads scoped authority, invokes M2 using the accepted LangGraph and model contract, then waits for PostgreSQL to confirm the committed changes. The model runs outside database transactions.

```mermaid
flowchart LR
  Relay[Signed Relay socket] --> M1[M1 admission, consent and output fence]
  M1 --> PG[(PostgreSQL)]
  M1 --> M2[M2 discovery graph]
  M2 --> OpenAI[Structured analysis model]
  M2 --> Repo[M3 repository]
  Repo --> PG
  PG --> Jobs[Scoped generation lease]
  Jobs --> M4[M4 generation input]
```

Set `VOICE_ENABLED=true` and `VOICE_DISCOVERY_MODE=durable` on an isolated runtime to activate M3. Startup verifies migration 005. Durable activation requires a project with an explicit stored objective. The synthetic operator command can provision a local invite alongside a defined fixture objective and participant. Existing legacy projects retain their historical fields and evidence. Voice-disabled API startup is credential-free and voice defaults to the M1 path. The simulated adapter remains available to local evaluation code.

## Evidence and question authority

```mermaid
sequenceDiagram
  participant R as Relay handler
  participant D as PostgreSQL
  participant P as Provider
  R->>D: Commit assistant turn, question intent and objective
  R->>D: Recheck live authority and stage submission
  R->>P: Send fenced question
  R->>D: Commit pending or failed delivery
  P->>R: Completed answer or interruption
  R->>D: Admit answer and bind adjacent persisted question
  R->>D: Read durable delivery, attempts and answer context
```

The socket supplies its observed assistant event. The repository checks the canonical session, ordering, preceding SME origin and actual recorded submission time. An intervening turn invalidates the association. An attempt counts once after the submission write commits. Unissued questions have no attempt effect. Interrupted submission remains a submitted attempt, with delivery uncertainty retained on the answer link. PostgreSQL stores the observed delivery state and never infers what the caller heard. M2-R02 still qualifies fragments and uses assistant questions as context.

A process can terminate after a question commits and before send, or after network submission and before PostgreSQL acknowledges the pending state. The next handler may have only a generated question or no qualified association. A replay emits no speech. Automatic session resume and exactly-once playback are outside this boundary.

An operation's canonical decision commits before the durable runtime submits its question or closing speech. The assistant turn links to that decision under the same session and current evidence fences. A terminal callback may recover a previously persisted closure assessment while keeping its own winning transport outcome. Reconciliation distinguishes current ownership, confirmed knowledge, a finished decision and unresolved external invocation. It never repeats model work or old speech.

The first durable ingress receipt is the canonical SME turn write. A final frame held in memory can still disappear during hard platform termination before this write. The existing bounded evidence-only drain remains in place for ordinary closure. Its committed rows can be identified even when no analysis ran. There is no documented provider guarantee of replay for a lost frame. [Reconciliation procedure](../runbooks/m3-discovery-reconciliation.md)

## Runtime metrics

Operation rows are required for correctness. An invocation accounting row commits before entering the analysis port. A completed response may add provider-reported token counts and an estimated price. A request with missing or cancelled completion can still incur charges. Deterministic caller control operates without recording model usage. Supplemental redacted timings and decision categories are best-effort. A trace ID and observation ordinal make an identical batch safe to retry. Confirmed model entry and available usage are tracked separately from the pre-invocation reservation and from trace persistence. No prompts, reasoning, transcript, question wording or provider error text is stored in telemetry.

The voice pool retains the M1 size and deadline watchdog. M3 live operations acquire scope through the existing authority row and release their connection before model analysis. Evidence and attempt history are bounded by the accepted Relay frame limit. The prompt remains bounded by M2 context limits.
