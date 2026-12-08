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
