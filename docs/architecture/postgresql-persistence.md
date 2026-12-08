# PostgreSQL persistence foundation

M0 defines repository boundaries only. No production database adapter or migration is implemented.

## Technology proposal

- ORM: Drizzle ORM.
- Runtime driver: `postgres.js` or the Neon serverless driver with interactive transaction support.
- Migration connection: direct, pooled-connection-independent PostgreSQL URL.
- Runtime connection: pooled Neon URL.
- Node.js is the only application language.

The final runtime driver must be verified against Neon transaction support before M3. A serverless HTTP-only client must not be assumed to support interactive transactions.

## Transaction boundaries

1. **Invitation admission:** atomically validate expiry and lockout, consume the code, bind the call and create the admitted session.
2. **Turn persistence and application:** persist the completed final turn, validated claims/gaps/contradictions and discovery updates in one transaction.
3. **Claim review and artifact invalidation:** optimistically check revision, record audit state and invalidate dependent artifacts atomically.
4. **Job claiming and completion:** claim with a fenced lease token and conditionally complete or fail only while that token remains valid.

## Data integrity

- Project/interview foreign keys and scoped evidence foreign keys prevent cross-project references.
- Unique indexes cover provider event IDs, interview turn sequences, artifact revisions and job idempotency keys.
- Claims use optimistic revisions; stale review requests are rejected.
- JSONB stores only Zod-validated artifact/profile payloads.
- Job leases use owner/token, expiry and conditional fenced updates.

## M0-R01 contract boundaries

The persistence composition interface depends on discovery ports, which depend
on provider-independent contracts; contracts do not depend on either package.
Expected domain outcomes are typed separately from infrastructure failures.
Implementations must propagate unexpected failures rather than report success.

Invitation admission receives a candidate code only within the trusted server
boundary. Its implementation must compare the code against the stored verifier
under the admission transaction, increment failed attempts and lock atomically,
and consume the invitation and bind the provider call only on success. Never
log or return the candidate code or stored hash.

Persist the final user turn idempotently before model analysis. In a subsequent
transaction validate the proposal and current scoped evidence, check expected
revisions, and atomically apply the changes using an idempotency record. A
review transaction checks scope and revision, records the review audit event,
updates the claim and invalidates dependent artifacts together.

Store artifact-claim dependencies relationally with the claim revision used
for generation. Artifact versions and claim revisions are independent; any
claim revision change conservatively makes its dependent artifacts stale.
Rejected, superseded, missing or out-of-scope claims also invalidate dependencies.
Use scoped foreign keys and unique constraints for each dependency; regenerate
with a new artifact version and new snapshots, without restoring review status.
Claims and evidence must be verified within the same transaction. Schema
validation establishes structure, not the semantic truth of a claim.

Job claim and completion use durable rows, atomic leases, attempt limits and
conditional fenced updates. A lost or expired lease cannot complete a job.
No permanent process is required. These rules describe future M3 enforcement;
no database implementation exists in M0.

## M0-R02 application and admission boundaries

```text
Untrusted model output
        |
        v
Strict proposal parsing
        |
        v
Authoritative context validation
        |
        v
Deterministic state preparation
        |
        v
Validated application command
        |
        v
Atomic repository boundary (M3, not implemented)
```

`prepareValidatedTurnChanges` owns command issuance. It parses proposals,
checks scoped source turns and references, resolves response-local proposal
IDs, assigns new IDs, revision zero, draft/open states and trusted timestamps,
and recalculates coverage. Existing coverage scores are replaced. A proposed
conversational confirmation remains uncommitted; it never approves a claim.
Structural source eligibility does not establish semantic support.

The issued command stores a private cloned snapshot, returns copies on read,
and rejects construction without its module-private issuer. The repository
must use `readValidatedTurnApplication` and must not accept a parsed
`ApplyTurnChangesInput` as proof. Serialized or reconstructed objects are not
issued commands; reload trusted context and prepare again after serialization.

M3 must enforce all preconditions inside one transaction, including scope,
interview and discovery revisions, immutable current/source turn snapshots,
claim and gap revisions, contradiction state, idempotency, entity state,
generated ID uniqueness and scoped foreign keys. Recheck evidence and
coverage in the transaction; `validateTurnApplicationPreconditions` is a
pure preflight, not a transaction, lock or durable idempotency mechanism.
Reject stale commands. Compare the complete locked contradiction records.

Artifact proposals undergo shared shape and graph/support validation, but
proposal-local node and edge IDs are not authoritative persisted entity IDs.
Before a new candidate becomes current, M4/M3 must call
`validateArtifactAdmission` using trusted records and recheck its exact claim
revision snapshots, scope, eligibility, uniqueness and initial draft/current
state in the persistence transaction. Draft, approved, edited and
clarification-requested claims are eligible if otherwise valid; rejected and
superseded claims are not. Artifact versions remain separate from claim
revisions. `inspectHistoricalArtifact` preserves snapshots and reports stale or
unavailable dependencies; it cannot reconstruct prior claim content from the
latest record. Read authorization remains a separate application concern.
No artifact creation repository is implemented in M0.

## M0-R03 consent and lifecycle preconditions

Live turn preparation requires the current authoritative interview to be
active and consented. It rejects pre-consent current turns, claim evidence
and coverage evidence, comparing parsed instants. Issued commands snapshot
the matching consent record; preflight rechecks live eligibility, the consent
snapshot and evidence timing even when the interview revision is unchanged.

M3 must repeat these checks against locked authoritative interview, consent
and source-turn records within the atomic application transaction. It must
reject withdrawn consent, closure, changed consent metadata and stale evidence;
the M0 preflight does not provide transaction isolation or admission proof.
M1 remains responsible for verified invitation and provider-call admission.
Post-call artifact generation is separate; an eventual bounded post-call
turn-finalisation policy requires explicit design and privacy review.
