# ADR 007 · Studio authentication and application boundaries

PostgreSQL owns local Knowledge Manager credentials and sessions. The operator provisions an account with an environment-supplied username and password. Scrypt derives a 64-byte verifier with a random salt, using N=32768, r=8 and p=3. Reprovisioning rotates the verifier and revokes that manager's existing sessions. A successful login issues a 256-bit random session token and stores its SHA-256 digest with an eight-hour expiry. Login replaces the incoming session when present. Logout deletes its digest. Production sends a Secure, HttpOnly, SameSite=Strict, host-only cookie. The development origin can use loopback HTTP. [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)

A fixed PostgreSQL window allows eight attempts per normalized identity in 15 minutes and 60 globally per minute. The global cap bounds work and storage across application instances. Anonymous and invalid logins share a public error. Browser mutations require the exact configured Origin and a session-bound CSRF header. Login requires the exact Origin. Session data stays in React state. Studio responses use private, no-store caching.

Role comes from a provisioned Studio credential. Project scope comes from the canonical project's creator ID. An authenticated request can operate on projects that manager owns. The server constructs the existing trusted actor context after the scoped read. There is no account-registration HTTP endpoint and no role or membership administration in the MVP. Legacy operator fixtures without a provisioned owner remain outside Studio until an authorized migration assigns ownership.

```mermaid
sequenceDiagram
  participant B as Studio browser
  participant A as Fastify Studio routes
  participant P as PostgreSQL
  B->>A: Same-origin sign-in
  A->>P: Reserve login attempt and read verifier
  A->>P: Store expiring session digest
  A-->>B: HttpOnly cookie and session CSRF token
  B->>A: Scoped request with cookie
  A->>P: Resolve manager and project owner
  A->>P: Call accepted scoped operation
  A-->>B: Validated private response
```

An exposed application endpoint cannot admit arbitrary evidence, manufacture a generation job, or publish artifacts. M1 signed callbacks handle consent and source eligibility. M3 and M4 govern review, replacement, leases and publication. The protected worker receives its dispatch credential only from the operator or authorized scheduler.
