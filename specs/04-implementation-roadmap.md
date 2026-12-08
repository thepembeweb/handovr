# Implementation roadmap
HND-PLAN-001 | Proposed | 2026-12-08

## Schedule
Internal release Jan 20; official deadline Jan 25 17:00 PST. 43 calendar days until internal release (not 43 workdays). Baseline 32 engineering days estimate is aggressive across holidays; prioritize complete vertical slice and cut stretch work. Dates are proposed, not availability commitments.

| Package | Target | Deliverable / acceptance |
|---|---|---|
| M0 Foundation & contracts | Dec 8–10 | pnpm workspace, strict TS, Zod DTOs, CI, synthetic fixtures, ports, docs, lint/typecheck/test/build |
| M1 Live voice spike | Dec 11–15 | Real inbound call, secure admission/consent, Relay adapter, interruption tests, hosting and cost evidence |
| M2 Discovery engine | Dec 16–22 | LangGraph turn loop, validated evidence, gaps/contradictions, coverage, simulated tests |
| M3 Durable state | Dec 18–27 | PostgreSQL repositories, unique indexes, revision checks, jobs/leases, real integration tests |
| M4 Artifacts | Dec 28–Jan 3 | Document, rules, workflow, graph, gap report; source IDs and validation |
| M5 Studio | Jan 4–10 | Setup, interview/invite, artifacts, review, trace; E2E |
| M6 Integrated QA & submission | Jan 11–20 | Real call to artifacts, evaluation, deployment, judge access, video and release checklist |
| Buffer | Jan 21–25 | Fix blockers, final submission, freeze |

M2/M3 can overlap after M0 contracts accepted; M4 relies on stable claim schema; M5 mock UI may overlap M4. Keep PRs small, independent review, exact-head CI evidence, no merge with unresolved blockers. Use branch names m0-foundation-contracts etc. No application code in this planning package.

## Monorepo
apps/api (Fastify, voice adapter, worker), apps/web (React/Vite/Tailwind), packages/contracts (Zod), packages/discovery (LangGraph/domain), packages/persistence (PostgreSQL), packages/fixtures, evaluations, specs. Prefer lean packages; no generic framework extraction. Node supported LTS and pnpm versions pinned during M0. Vitest/Playwright, GitHub Actions. Local development mocks allowed, real-provider gates required.

## M0 contract checklist
Project, participant, invite, consent, interview state machine, normalized voice events, conversation turn, claim and evidence, discovery profile/dimensions, gap, contradiction, artifact, review action, job, usage/trace. Define typed repository/model/voice ports and failure taxonomy. API routes as MVP; use explicit auth boundaries; no real provider required for M0. Tests for schemas, deterministic coverage, legal transitions, reference integrity and synthetic scenario. Document commands and .env.example. Avoid building M1+ in M0.

## Scope control
Critical path: secure real call -> adaptive question -> persisted evidence -> reviewable artifacts -> judge demo. P0 retained from spec 01; defer outbound, text mode, graph reasoning, RAG, connectors, multi-expert, full publication, exports. If schedule slips simplify visual polish/graph layout and trace UI first; do not cut real call, provenance, consent or judge access. Any removal of P0 requires explicit scope decision.

## Risks
Phone number/regional availability and WSS deployment (M1 early); latency (measure, compact prompts); ASR errors (confirmation and source provenance); evidence hallucination (schema+reference checks and eval); concurrency/retries (unique keys/revision/lease); cost (usage caps and funded judge access); deadline/holidays (buffer); private repo/license (owner release action); IP (synthetic data and original implementation); model/provider changes (pin and verify). Twilio account, number, South African call availability, $20 promotional credit and hackathon eligibility/registration confirmed by owner. Neon and Vercel selected; deployment and live end-to-end acceptance pending.


## Infrastructure decision amendment — 2026-12-08
See [06 Infrastructure decisions](06-infrastructure-decisions.md) for the controlling Neon/Vercel architecture and owner-confirmed provisioning status. Interview duration targets are conditional on M1 verified function limits; no permanent worker or in-memory authoritative state on Vercel. No provider deployment or end-to-end call acceptance is implied.
