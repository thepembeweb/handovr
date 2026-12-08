# M0 — Foundation and Contracts

**Remediation in progress:** M0-R01 changes public contracts and corrects
defects in this original report. See
[M0-R01 remediation](M0-R01-domain-contract-hardening.md) for current status;
the original readiness assessment below is not independent acceptance.
The subsequent [M0-R02 report](M0-R02-authoritative-boundary-artifact-admission.md)
records the additional authoritative application and artifact admission work.
See [M0-R03](M0-R03-consent-lifecycle-enforcement.md) for the later consent
and lifecycle correction.

## Effective baseline

- Planning baseline and latest fetched `main`: `e8e2fe4461f9139fdbabab43f520f8ba391e72c4`
- Implementation branch: `feat/m0-foundation-contracts`
- Repository: `thepembeweb/handovr`

## Implementation summary

M0 adds a pnpm TypeScript monorepo, Fastify and Vite applications, Zod domain contracts, deterministic discovery policies, typed provider and repository ports, PostgreSQL design documentation, synthetic fixtures and evaluation structure.

## Packages and files introduced

- `apps/api`
- `apps/web`
- `packages/contracts`
- `packages/discovery`
- `packages/persistence`
- `packages/fixtures`
- `evaluations`
- `docs/architecture`
- `.github/workflows/ci.yml`
- `AGENTS.md`
- `.github/copilot-instructions.md`

## Specification traceability

- MVP domain scope: `specs/01-mvp.md`
- Hackathon constraints: `specs/02-hackathon-compliance.md`
- Voice contract boundaries: `specs/03-voice-architecture.md`
- M0 roadmap: `specs/04-implementation-roadmap.md`
- Evidence and evaluation: `specs/05-discovery-evaluation.md`
- Neon/Vercel architecture: `specs/06-infrastructure-decisions.md`
- Demo scope: `specs/07-demo-video.md`

## Architecture decisions

- Node.js 22 and pnpm 10.28.1 are pinned.
- Fastify, React/Vite/Tailwind, Zod and Vitest are used.
- Drizzle ORM with a transaction-capable PostgreSQL driver is proposed for M3.
- Runtime repository implementations, provider adapters and production database resources are deferred.

## Domain contract inventory

Common, identity, project, interview, voice, turn, claim, discovery, gap, contradiction, artifact, review, job, usage and execution contracts are exported by `@handovr/contracts`. Model-facing turn analysis is runtime-validated.

## Test results

Final workspace run: 35 tests passed across 4 test files: 9 contract, 18 discovery, 5 API and 3 web tests.

## Validation commands

Commands required by the M0 acceptance gate:

- `pnpm install --frozen-lockfile`
- `pnpm format:check`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm build`

CI status: Pending; the workflow is prepared but has not been observed on GitHub.

## Known limitations

- No live provider or database integration.
- No authentication or invitation verification.
- No artifact generation or graph rendering.
- No PostgreSQL migrations or repository implementations.
- Neon/Vercel behavior and interview limits remain unverified.
- Evaluation annotations beyond the complete-process golden scenario remain pending.

## Specification ambiguities and assumptions

- The interview terminal transition matrix conservatively permits terminal states to return to processing only for completed interviews and otherwise does not permit reactivation.
- Duplicate terminal notifications are treated as idempotent observations rather than duplicate closure actions.
- Interview duration variables remain configurable and are not tied to a Vercel limit.
- Conversation Relay is not claimed compatible until M1 protocol verification.

## Explicitly deferred functionality

All M1-M6 provider integrations, live calls, authentication, migrations, jobs, artifact rendering and evaluation quality runs are deferred.

## M1 readiness assessment

M0 provides the contract, state, evidence and provider-port foundation needed for M1. M1 remains blocked on live Twilio/Conversation Relay, Vercel and Neon verification and owner-approved infrastructure decisions.
