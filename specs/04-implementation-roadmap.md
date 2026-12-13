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

## Owner-approved sequencing amendment — 2026-12-08 (SAST)

The owner explicitly approved merging PR #4's partial close-out, recording this sequencing amendment, carrying forward the three outstanding M1 live gates and preparing M2. M1 source is accepted (PR #2, `cbb7900dc6fd4a67218ca1d7e12ed62fee203313`); initial live evidence is accepted (PR #3); partial close-out is accepted (PR #4, `4b6eaab16dd1bfe92ee42e2e4f60064ed2ea39c1`). Final M1 live acceptance is **pending**, not waived.

M2 deterministic development and source review may proceed against the accepted M1 implementation while authorized callers are unavailable. Use simulated interviews, isolated repositories and provider-independent tests. This permission is not final M1 or M2 acceptance, authorization to change the retained acceptance deployment, or authorization to incur additional provider charges. M2 may merge independently accepted deterministic source work without treating the deferred M1 live gates as passed; unresolved M2 source blockers still prohibit merge. Integrated live discovery acceptance and release remain gated on completing the following M1 items and applicable M2/M3/M6 requirements:

- M1-LA-001: corroborate overlapping active Relay sessions with paired provider and scoped SQL evidence.
- M1-LA-002: measure caller speech-end to first audible response; report samples, median and P95 against the existing targets.
- M1-LA-004: demonstrate live silence closure, durable terminal state and preserved evidence.

M1-LA-003 retains only the previously recorded owner-approved exception for exact Relay charges and promotional-credit allocation; recheck billing before spending and preserve the cumulative USD 2 Twilio and USD 0.25 OpenAI ceilings. M1-LA-005 is passed: retain existing acceptance routing per owner decision; verify rollback availability before future routing changes. No further gates, security controls, release requirements or P0 scope are waived. Complete the outstanding live checks when authorized callers are available, preferably with the combined operator procedure in the [partial close-out report](../docs/acceptance/M1-LA-R01-final-live-acceptance.md). Preserve the existing M1 deployment and evidence until a separately authorized integrated acceptance deployment is ready.

## M6 readiness sequencing and Phase 2 deferred work

M6-C is the offline readiness package for the integrated voice and Studio journey. It follows the partial M6-B4-LA01 evidence merge in PR #19. The stopped comparison remains incomplete. Real-model quality evaluation, the controlled live journey and release acceptance retain their own requirements and authorization. [M6-C readiness record](../docs/acceptance/M6-C-integrated-voice-readiness.md)

**Cache-Write Pricing and Accounting Integrity (proposed M6-B4-R02)** is deferred to Phase 2 by owner decision. Future work covers correct pricing for the supported cache-write lifetimes, mutually exclusive token accounting, pricing provenance and versioning, regional and service-tier applicability, confidence classification, historical receipt reconciliation and deterministic regression coverage.

Existing financial gates and classified receipts continue to apply. Keep unresolved reserves held and require reconciliation and explicit authorization before any dependent paid activity. [Partial comparison and ledger](../docs/acceptance/M6-B4-LA01-controlled-prompt-compactness-comparison.md)

### M6-E release and submission preparation

M6-E is the offline release-preparation package within **M6 Integrated QA & submission**, following the merged M6-D-R01 caller-stop remediation. It consolidates the release gates and produces the public documentation, audit, judge, demonstration and submission drafts. The accepted scope excludes live or paid acceptance, model promotion, deployment, publication and submission. The existing M6 acceptance gates and Phase 2 accounting deferral remain in force. [M6-E preparation report](../docs/acceptance/M6-E-release-submission-preparation.md)

### Proposed M6-F release decision and public candidate preparation

M6-F follows accepted M6-E within **M6 Integrated QA & submission**. It prepares owner decisions, package hygiene and a locally verified source export. The proposed M6-F-LA01 owner checkpoint precedes financial reconciliation and separately authorized discovery and artifact evaluations. Approved profiles and human results precede an authorized acceptance target and controlled live testing. Release deployment, judge access, demo recording, licensed source publication, submission and freeze each require their own evidence and approval. The Phase 2 accounting deferral and existing acceptance requirements stay in force. [M6-F preparation report](../docs/acceptance/M6-F-release-decision-public-candidate.md)

### Proposed M6-G Nano discovery candidate preparation

M6-G prepares offline source and evidence for one evaluation-only discovery profile within **M6 Integrated QA & submission**. It addresses the discovery latency and model-selection release blocker under the existing MVP feature freeze. Production discovery and artifact selection are pending. A representative provider screen, human quality evaluation, and release each require their own evidence and authorization. [M6-G candidate preparation](../docs/acceptance/M6-G-nano-discovery-candidate-preparation.md)

### Proposed release delivery packages after M6-I-001

The [release scope disposition and exact candidate review](../docs/release/M6-I-001-release-scope-disposition.md) preserve the owner-approved MVP feature freeze. The [release execution roadmap](../docs/release/M6-I-001-release-execution-roadmap.md) proposes M6-I-002 for blocker resolution and candidate freeze, M6-J-001 for controlled release deployment and judge readiness, M6-J-002 for genuine demonstration evidence, and M6-K-001 for clean-source publication and final submission. The [post-release backlog](../docs/release/M6-I-001-post-release-backlog.md) preserves the named deferrals and unresolved findings.
