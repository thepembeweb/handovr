# Handovr

**handovr.**

Human expertise. Captured.

Handovr is a voice-first knowledge discovery application. It interviews subject matter experts and turns their expertise into structured, evidence-linked knowledge that people can review.

## Why Handovr

A process can be spread across several people and a set of documents that no longer reflect how work gets done. Exceptions go undocumented, rules omit conditions, and ownership can be unclear. When someone hands over a role, the next person needs to know what was said, where a rule applies, and what still needs verification.

## From interview to knowledge

1. A Knowledge Manager signs in to Studio, creates a project, adds a participant, and issues an expiring, one-time interview invitation.
2. Signed Twilio admission binds the call to the interview. The caller hears the AI and transcription disclosure and gives consent before discovery begins. Refusal and withdrawal affect what work is permitted.
3. The interviewer asks adaptive follow-up questions. The application stores eligible completed turns and validates structured proposals against scoped evidence. It tracks unanswered questions and possible contradictions for review.
4. A durable generation job produces versioned drafts. Studio shows the knowledge document, business rules, process workflow, knowledge graph, knowledge gap report, and interview summary, including the transcript.
5. The manager follows a claim to its transcript evidence, reviews or corrects the claim, and can explicitly regenerate affected artifacts. History and execution traces remain available to the authorized manager.

## Architecture

Twilio Conversation Relay handles speech and turn-taking on a telephone call. Handovr uses Fastify for signed voice ingress and Studio APIs, OpenAI adapters for structured discovery and synthesis, and Neon PostgreSQL for durable application state. Vercel hosts the packaged entry points and Studio assets. Separate signed voice and protected Studio boundaries have been exercised in controlled staging. The full local journey uses signed loopback voice events and scripted models.

| Location                           | Role                                                                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `apps/api`                         | Fastify REST and WebSocket handlers, PostgreSQL repositories, OpenAI adapters, and protected artifact dispatch |
| `apps/web`                         | React, Vite, Tailwind, and the Knowledge Manager Studio                                                        |
| `packages/contracts`               | TypeScript domain types inferred from Zod schemas, independent of providers                                    |
| `packages/discovery`               | LangGraph orchestration and deterministic lifecycle, evidence, and coverage rules                              |
| `packages/persistence`             | Shared persistence boundaries                                                                                  |
| `packages/fixtures`, `evaluations` | Synthetic scenarios, annotations, and offline evaluation inputs                                                |

Models propose. Application code validates scope, eligible evidence, revisions, consent, and lifecycle policies before it can change durable state. Human reviewers assess whether the evidence actually supports a claim. [Architecture overview](docs/architecture/overview.md)

## Run a local demonstration

Install Node.js **22.19.0** and pnpm **10.28.1**. Run these installation commands from the repository root.

```powershell
corepack enable
pnpm install --frozen-lockfile
```

These commands start and check the default local API without provider credentials.

```powershell
pnpm --filter @handovr/api dev
Invoke-RestMethod http://127.0.0.1:3001/api/health
```

Run the health request from a separate shell. For standalone Studio, follow the [local Studio runbook](docs/runbooks/m5-local-studio.md) to start disposable PostgreSQL 17, migrate it, and provision a synthetic manager. The [browser testing runbook](docs/runbooks/m5-browser-testing.md) sets up Chromium and runs the full simulated interview, artifact, and review journey with local PostgreSQL, signed callbacks, a local Relay WebSocket, and scripted model responses.

```powershell
pnpm --silent discovery:simulate
pnpm --silent discovery:evaluate
pnpm --silent artifacts:evaluate
```

These commands run scripted scenarios without paid providers. [.env.example](.env.example) documents local overrides. Keep credentials and private interview data out of source control.

## Validation

```powershell
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

Use a disposable local database for PostgreSQL and browser tests. Accepted evidence includes [Studio's scripted browser journey](docs/acceptance/M5-handovr-studio.md), [scoped staging admission and consent](docs/acceptance/M6-C-LA01-R01-remaining-studio-admission-consent.md), and [durable caller-stop regression coverage](docs/acceptance/M6-D-R01-durable-caller-stop-assessment-integrity.md).

## Release limitations

Real-model discovery quality and artifact faithfulness still require human-adjudicated evaluation. Concurrent live Relay sessions, caller-perceived latency, and live silence closure still require controlled evidence. The retained OpenAI model retires before the required judging support horizon. Discovery and artifact production replacements are pending, and Luna and the compact prompt remain evaluation-only. Existing costs and reserves are historical and reconciliation remains open. Judge access and the release deployment are pending. Cache-write pricing integrity is deferred to Phase 2. The MVP scope also defers capabilities such as outbound calling, long-session continuation, enterprise integrations, and multi-expert reconciliation. [Release gates](docs/release/release-readiness-register.md) · [Specifications](specs/README.md)
