# Infrastructure decisions
HND-INFRA-001 | 2026-12-08 | Provider decisions confirmed by owner; implementation details proposed.

## Confirmed
- PostgreSQL with Neon; Vercel hosting.
- Twilio account created, number +18443256107, South African call availability confirmed by owner, promotional credit USD 20.
- Hackathon registration and eligibility confirmed by owner.
- These are owner-reported facts, not independently tested provisioning. No secrets or account identifiers other than the supplied demo phone number. Publicize number only for intended demo.
- OpenAI, LangGraph.js and standalone scope retained. Conversation Relay remains preferred pending live acceptance.

## Vercel
Native WebSockets GA Oct 20 2026: https://vercel.com/changelog/websocket-support-is-now-generally-available
Connections bound to function max duration: https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections
Documented Fluid Compute limits: https://vercel.com/docs/functions/limitations (Hobby 300s, Pro 800s). Verify actual current project plan/runtime limits. Existing 15/30 minute interview targets conflict with these documented limits. Do not promise uninterrupted 15-minute calls.
Proposed M1 initial cap: 4 minutes on Hobby or 12 minutes on Pro, measured from connection start with safety margin; actual cap derived from verified limits, including handshake and shutdown overhead. Gracefully summarize, persist and close before timeout. Longer interviews require verified Twilio reconnection/continuation behavior or explicit scope/architecture decision. No automatic fallback provider without owner approval.
Deploy Vite assets and Node REST/WSS endpoints from same monorepo; validate Fastify/ws entrypoint compatibility, stable TLS URL, Twilio signature verification, deployment protection exceptions scoped to signed voice routes, cold starts, idle timeout, two concurrent calls and graceful close. Avoid authoritative in-memory state or reliance on process affinity; reconnects may hit another instance. No permanent worker. Job execution via authenticated bounded invocation (evaluate Vercel Queues or scheduled dispatcher, plan limits/costs); SQL job table authoritative, idempotent retries and lease recovery. Ensure dispatch continues without browser open; prove real execution before acceptance.

## Neon PostgreSQL
Use pooled runtime connection string and direct migration connection as appropriate; TLS, secrets in Vercel environment variables. Choose region near backend after latency testing. Local PostgreSQL via Docker, isolated Neon test branch/database for live integration. No production data in preview environments. Proposed SQL migration tool/driver selection in M0 (transaction support required; evaluate pg + Drizzle or equivalent; do not assume HTTP driver supports interactive transactions).
Tables: users, projects, participants, interviews, conversation_turns, knowledge_claims, claim_evidence, discovery_states, gaps, contradictions, artifacts, artifact_claims, jobs, usage_events, execution_events, review_events. Primary keys, scoped foreign keys, unique provider-event/turn/idempotency keys, revision constraints, indexes by project/interview/status. JSONB for validated structured artifact/profile payloads; relational source links for provenance. Atomic admission and turn application, optimistic revision checks, job claims using transaction/row locks or atomic update with lease token, stale lease recovery and fenced completion. No vector extension required. Migrations repeatable in CI; test constraints, rollback, concurrency, tenant/project isolation, evidence integrity, job retries and deletion against real PostgreSQL.

## M1 acceptance additions
Actual deployed Vercel WSS call from supplied number, consent and invite checks, interruption and graceful duration cap, durable state across invocations, measured call latency/cost, protected routes, job dispatch proof of concept. Record plan and region, exact runtime limits, redacted evidence, and credit consumption. If incompatible, report blocker and propose choices; do not claim live acceptance. Neon provisioning and Vercel deployment remain pending verification. No paid upgrades authorized by this decision.

## OpenAI model profiles

OpenAI workload profiles are selected explicitly for durable discovery and artifact synthesis. Release preparation checks both configured models against the planned support horizon and requires measured workload acceptance before approving an evaluation profile. The retained legacy model shuts down before the submission and judging window. [M6-B2 lifecycle evidence](../docs/acceptance/M6-B2-model-lifecycle-migration.md)

## Budget
$20 Twilio credit confirmed; monitor actual balance and usage; maintain judge availability with owner-approved funding. Neon and Vercel plan/costs unconfirmed; measure before spending. Keep repository private until approved public release and secret scan.
