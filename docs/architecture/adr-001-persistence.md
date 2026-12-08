# ADR-001: Drizzle ORM and PostgreSQL driver

Status: Proposed for M3.

Use Drizzle ORM with a transaction-capable PostgreSQL driver for Neon. Runtime connections use Neon's pooled URL; migrations use an unpooled/direct URL. M0 does not provision Neon or implement repositories.

Rejected alternatives:

- HTTP-only database clients: not suitable by themselves for interactive transaction boundaries.
- MongoDB, Redis and graph/vector databases: outside the confirmed architecture.

M0-R01 retains this proposal. Its scoped ports and revision-snapshot contracts
are provider-independent; transaction-capable driver selection and actual
database constraints remain M3 decisions and are not verified here.
