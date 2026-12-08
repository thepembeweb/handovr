# M1 PostgreSQL persistence

The migrations in `apps/api/migrations/` own the isolated `handovr_m1` schema. The operator migration uses a direct TLS connection and a transaction with a migration lock. Timeouts are transaction-local so they work through Neon PgBouncer and do not bleed into later transactions. Runtime uses a TLS-verified pooled Neon endpoint. PostgreSQL must support interactive transactions for row locks and related writes. The `pg` Node driver and scoped, parameterized SQL implement this slice directly. M3 can consolidate the schema and migration ownership when it introduces the full repositories and preferred ORM.

- Projects and participants are synthetic. Scope is enforced using composed keys and scoped foreign keys. Each interview stores its canonical lifecycle and consent record with an optimistic revision.
- Calls initiate one short-lived Gather sequence. A twelve-digit code has six random selector digits and six random verifier digits. The database retains a keyed selector and a separate HMAC-SHA256 verifier, never plaintext digits. The server secret is required to test guesses offline. Both the call and the invitation enforce up to five unsuccessful attempts. The Gather challenge rotates after a processed attempt. Duplicate callbacks are fenced by that challenge and the call row. Invitation use and CallSid binding are committed in one transaction.
- Only signed acceptance records the canonical M0 disclosure version, timestamp, participant, interview, scope acceptance, and consent revision. Consent is carried through the M0 discovery guard under lock. Setup checks the same CallSid and consent callback binding and requires exclusive durable ownership. Revisions prevent stale writes. Terminal callbacks are idempotent. The persisted deadline also fences writes if a function is lost. A missing terminal callback can leave lifecycle metadata stale until the operator reconciles that call against Twilio.
- Completed turns are validated, scoped, timestamped and idempotent. Assistant output tracks generated, queued/uncertain and failed responses. Provider IDs and content remain out of structured logs. SQL retains call duration when a signed status callback supplies it. Execution and model token counts and cost estimates use structured runtime logs with a random call trace ID after setup.
- The dispatch slice holds a durable attempt count, an expiring lease with a unique token, and a conditional completion timestamp. Three expired or failed attempts exhaust the job. Completion retries cannot duplicate the timestamp.

M2 can consume eligible turns through the accepted evidence boundaries. M3 owns the staged migration into long-term project, interview, evidence, job and execution repositories.

## Lifecycle and evidence boundaries after M1-R01

DTMF 9 closes the local input gate immediately, invalidates active model work and discards pending uncommitted evidence. The withdrawal transaction locks the call, then its interview. It verifies the immutable call, Relay session, project and interview binding and parses the original M0 grant. It records the database time, the originating session, the application event ID and the disclosure version alongside the canonical `withdrawn` status. A previously terminal outcome and the original grant remain intact. Repeated withdrawal returns the original result without changing revision or audit metadata. The socket retries once after 100 ms when the write throws. If both writes fail or the operation cannot be confirmed, it closes discovery, reports a redacted failure and leaves reconciliation to an operator using authoritative evidence.

```mermaid
sequenceDiagram
    participant Relay as Signed Relay session
    participant HTTP as Signed terminal callback
    participant DB as PostgreSQL
    Relay->>Relay: Receive DTMF 9, stop input and output, abort model
    HTTP->>DB: Lock call then interview, record terminal outcome
    DB-->>HTTP: Commit terminal outcome
    Relay->>DB: Lock same rows, verify original session and grant
    DB-->>Relay: Commit withdrawal and retain terminal outcome
```

If withdrawal commits first, the terminal callback leaves the privacy state and termination outcome untouched. It may still fill the call duration. The first signed acceptance or decline for the consent step is stored with its disclosure version. An identical accept can replay the connection instructions only before activation. An authenticated conflicting decline cancels a pending connection in the same transaction and returns hangup instructions. The first grant stays in the audit record. The conflict does not act as a Relay privacy-withdrawal event. If ordinary closure is in progress, the authenticated socket can still record DTMF 9 until it sends its terminal message. Discovery stays closed during that interval.

Only an authenticated, established socket can issue a receipt for a completed prompt. The private in-memory receipt binds the scoped session, frame sequence, event identity and trusted server receipt time. The database checks the original grant and session, scope, active revision or ordinary closure cutoff, and the persisted total duration. It rejects a receipt made before consent or activation, at or after the durable close time, or at or after the session deadline. It inserts only SME turns under the existing session/event uniqueness constraints. An identical text in two distinct frames remains two turns. Receipt time uses the application clock and the closure cutoff uses the database clock, so skew near the boundary can cause conservative rejection.

```mermaid
sequenceDiagram
    participant Relay as Signed Relay session
    participant App as Socket runtime
    participant DB as PostgreSQL
    Relay->>App: Completed prompt
    App->>App: Bind scoped receipt and ordering
    Relay--xApp: Disconnect
    App->>App: Stop input and model work
    App->>DB: Submit accepted receipts within the reserve
    DB-->>App: Commit eligible SME turns once
    App->>DB: Close existing session if still active
```

A local ordinary close permits one drain batch of up to eight accepted frames for at most five seconds, further restricted by the remaining shutdown budget. If a terminal webhook closed the database first, the same transaction compares the receipt against the stored cutoff and admits only pre-closure evidence within the bounded window. The path never triggers model work, assistant output or reopening. Uncommitted evidence is discarded on local withdrawal, and the write transaction checks that gate after acquiring the locks and before commit. An independent withdrawal uses the same database locks. Once a transaction commits, its evidence remains subject to the existing retention policy. A network send and a SQL commit are separate operations.

M1-R01 adds `002_voice_lifecycle.sql`. Migration `001` remains immutable. The existing advisory lock protects repeatable, ordered application of both versions. A legacy close has no trusted cutoff and cannot admit late evidence. Legacy consent stays intact. A pre-upgrade grant without a recorded decision identity cannot replay connection instructions, so use a fresh invite after an upgrade. M3 owns durable ingress across hard process termination, full retention and broader persistence. M2 owns adaptive discovery.

## Session establishment and bounded shutdown after M1-R02

The socket uses five transport phases. `awaiting_setup` accepts the first valid setup frame and can stop without opening a transaction. `establishing` holds provisional input while PostgreSQL checks the signed call and account, invitation, consent and scoped Relay binding. `active` starts only after the setup transaction returns and a fresh authority check succeeds. `closing` blocks greeting, model calls, output and provisional promotion. `closed` accepts no further input and leaves only bounded socket teardown. PostgreSQL continues to own the interview lifecycle.

Conversation Relay sends setup when it establishes a connection and sends prompt frames as it recognizes the caller's speech. The protocol does not wait for Handovr's SQL acknowledgment before sending prompts. Handovr buffers validated completed prompts after a valid setup frame within its eight-frame pending limit. Promotion retains the original local receipt time and sequence, checks that the frame was received strictly after the stored activation time, and still requires the repository's consent, scope, revision and deadline checks. Prompts before or indistinguishable from the activation boundary are rejected with a redacted count. Partials are not promoted. Failed, cancelled or overflowing setup releases all provisional content. Two identical utterances in separate frames retain distinct event identifiers. [Conversation Relay messages](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages)

```mermaid
sequenceDiagram
    participant Relay
    participant Socket
    participant DB as PostgreSQL
    Relay->>Socket: Signed connection and setup frame
    Socket->>DB: Begin and check admitted consented binding
    Relay--xSocket: Disconnect or DTMF 9 while setup is in flight
    Socket->>Socket: Close input and discard provisional frames
    DB-->>Socket: Return activation or signal uncertain commit
    Socket->>DB: Verify exact activation attempt and end or withdraw
    DB-->>Socket: Confirm terminal outcome when possible
    Note over Socket: Greeting, discovery and evidence promotion stay disabled
```

Pre-setup DTMF 9 stops the transport without changing consent. Once setup has actually started, DTMF 9 stops the socket immediately and remains pending until an authoritative binding can be established. PostgreSQL checks local eligibility before claiming and again before submitting commit. If an already-running commit wins the race, the returned binding is available only for termination or withdrawal. Activation assigns a fresh value to the existing SQL call trace ID. An uncertain commit carries the attempted binding for a bounded cleanup check against that exact persisted trace, call, session and scope. Closure uses the immutable activation binding even after a revision has advanced. Discovery and output still enforce the live revision. An unverified or failed attempt cannot change another session or fabricate withdrawal. A competing signed terminal callback keeps its historical outcome.

The monotonic live deadline governs discovery. Shutdown takes the earlier of ten seconds from local closure and the configured runtime limit with 500 ms left for the platform. It reserves a second for transport and up to 3.5 seconds for terminal SQL before allowing a drain. Evidence has a five-second window further clipped by live and shutdown cutoffs. Below 100 ms of useful work, a new drain or terminal write is not started. An early or failed drain reports unconfirmed evidence counts. DTMF 9 cancels an in-flight evidence operation, clears uncommitted receipts and prioritizes withdrawal. Withdrawal retries once with its original event identity if the budget permits.

The PostgreSQL budget covers checkout through commit or rollback. Scoped statements start only with time remaining. Transaction-local lock and statement timeouts are capped by the remaining budget at configuration. PostgreSQL 17+ also receives a transaction-local total timeout. A watchdog discards timed-out or cancelled driver leases, and a checkout that completes too late is returned unused. A timed-out or disconnected commit response is uncertain. The application does not infer rollback, and a retry uses the same durable identifiers. If infrastructure ends first or the database is unreachable, reconciliation can remain unconfirmed. [node-postgres pool release](https://node-postgres.com/apis/pool#releasing-clients) · [PostgreSQL transaction and lock timeouts](https://www.postgresql.org/docs/17/runtime-config-client.html) · [Neon transaction pooling](https://neon.com/docs/connect/connection-pooling)

M1-R02 uses the existing schema and migrations. In-memory receipts still disappear on hard termination before commit. The platform and the database can race socket closure, and a transport abort does not establish that the provider stopped billing.

- [Neon pooled connections and transaction mode](https://neon.com/docs/connect/connection-pooling)
- [Neon serverless driver and transaction options](https://neon.com/docs/serverless/serverless-driver)
- [Neon startup parameter restrictions](https://neon.com/docs/connect/connection-errors#unsupported-startup-parameter)
