# Handovr

**handovr.**
_Human expertise. Captured._

Handovr is a standalone, voice-first knowledge discovery application that interviews subject matter experts with adaptive questioning and turns their expertise into evidence-linked, human-reviewed business knowledge.

## Status

The M5 Studio candidate brings authenticated project setup, interview invitations, evidence-linked artifacts, knowledge review, regeneration and execution trace into the browser. The validation journey uses disposable PostgreSQL, signed local voice events and scripted models. See the [Studio source candidate](docs/acceptance/M5-handovr-studio.md).

## Architecture

- `apps/api`: Fastify Studio and signed voice routes, PostgreSQL repositories and protected artifact dispatch
- `apps/web`: React, Vite and Tailwind Studio
- `packages/contracts`: Zod schemas and inferred TypeScript domain types
- `packages/discovery`: deterministic profile, coverage, lifecycle and evidence policies
- `packages/persistence`: repository boundaries and PostgreSQL design documentation
- `packages/fixtures`: deterministic synthetic discovery data
- `evaluations`: annotated evaluation fixture structure

Contracts do not depend on application packages or provider SDKs. Model and provider data are untrusted proposals until validated by application code.

Coverage calculation takes project/interview scope, assessments and eligible
completed SME turns. Missing dimensions count as unexplored. Artifacts record
claim revision snapshots separately from artifact versions; structural parsing
must be followed by scoped reference validation.

Turn proposals require `prepareValidatedTurnChanges` with trusted scoped
context; parsed operation DTOs are not validated commands. Repositories must
read the issued command and recheck its preconditions inside the atomic
transaction. New artifact candidates require `validateArtifactAdmission`;
`inspectHistoricalArtifact` reports stale or unavailable dependencies without
replacing recorded revisions. Neither policy establishes semantic truth.

## Prerequisites

- Node.js 22
- pnpm 10.28.1

## Installation

```powershell
corepack enable
pnpm install --frozen-lockfile
```

Copy `.env.example` to `.env` for local overrides. The default API starts without provider credentials.
Explicit API factory overrides use the same schema and defaults as environment
loading, but do not merge with the process environment.

## Development

```powershell
pnpm dev
```

- API: `http://localhost:3001`
- Studio: `http://127.0.0.1:3000` after local provisioning

Use the [local Studio runbook](docs/runbooks/m5-local-studio.md) to start PostgreSQL and provision a Knowledge Manager. Use the [browser testing runbook](docs/runbooks/m5-browser-testing.md) for the complete scripted voice-to-artifacts journey.

## Validation

```powershell
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Specifications

- [Specification index](specs/README.md)
- [MVP](specs/01-mvp.md)
- [Hackathon compliance](specs/02-hackathon-compliance.md)
- [Voice architecture](specs/03-voice-architecture.md)
- [Implementation roadmap](specs/04-implementation-roadmap.md)
- [Discovery and evaluation](specs/05-discovery-evaluation.md)
- [Infrastructure decisions](specs/06-infrastructure-decisions.md)
- [Demo video](specs/07-demo-video.md)

## Environment

See [.env.example](.env.example). Studio uses PostgreSQL and an explicit browser origin. Voice and generation have separately validated configuration. Never commit real credentials or interview data.

## Current limitations

Integrated live telephone and model-quality acceptance remain open. See the [Studio handoff](docs/acceptance/M5-handovr-studio.md#handoff).
