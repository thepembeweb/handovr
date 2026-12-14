# Handovr

Handovr is a voice-first handover tool. It interviews subject matter experts by phone and turns their knowledge into drafts that a knowledge manager can check against the conversation.

A handover checklist can explain the usual process and miss what happens when an approval is delayed or two rules conflict. Handovr asks follow-up questions, records what the caller said, and gives the next person a way to see the supporting evidence and the questions that are still open.

## How it works

The application implements the workflow below. The local scripted evaluations exercise discovery and artifact generation with synthetic data and scripted model responses. A telephone interview requires a configured Twilio Voice number, signed callbacks, Conversation Relay, PostgreSQL and OpenAI. Generation also requires an authorized dispatcher. Genuine Twilio calls, an accepted production deployment and public judge access are still awaiting independent live release acceptance. Scripted results establish local behavior only.

1. In Studio, a knowledge manager creates a project, adds a participant, and issues a short-lived, single-use interview invitation.
2. The participant calls the configured Twilio number. Signed admission binds the call to the interview, and AI and transcription disclosure and consent precede discovery.
3. Handovr asks contextual follow-up questions. It validates structured model proposals against the interview's scope and eligible conversation turns before updating durable state.
4. A generation job creates versioned drafts for the knowledge document, business rules, process workflow, knowledge graph, gap report, and interview summary with transcript evidence.
5. In Studio, a reviewer can follow a claim to the source turn, record a decision or correction, and explicitly regenerate affected drafts while retaining the earlier versions.

## Architecture

Twilio Voice and Conversation Relay connect the call to a TypeScript and Fastify API. LangGraph orchestrates discovery, OpenAI adapters propose structured updates, and Zod validates the runtime contracts. PostgreSQL stores scoped evidence, claims, and generation jobs. React, Vite, and Tailwind power Studio. The deployment design uses Vercel and Neon PostgreSQL. [Architecture overview](docs/architecture/overview.md)

## Set up locally

Use Node.js **22.19.0** and pnpm **10.28.1**. From the repository root, install the locked dependencies and start the API.

```powershell
corepack enable
pnpm install --frozen-lockfile
pnpm --filter @handovr/api dev
```

With the default configuration, Studio and voice are disabled and the API starts without provider credentials. Open the health endpoint in a browser or check it from a second PowerShell window.

```powershell
Invoke-RestMethod http://127.0.0.1:3001/api/health
```

For Studio, use the [local setup runbook](docs/runbooks/m5-local-studio.md). It starts disposable PostgreSQL 17, applies the checked-in SQL migrations, provisions a synthetic manager, and starts the API and Vite. Use [.env.example](.env.example) as the configuration reference. The API's dev command reads an optional root `.env`. Keep provider credentials, database URLs, and invitation codes in private configuration.

## Configure a live deployment

The [live deployment guide](docs/runbooks/live-deployment.md) covers Neon migrations and Studio provisioning, production environment variables, Vercel packaging, Twilio signatures and Conversation Relay, and OpenAI workload selection. The defaults in `.env.example` support local setup. Model qualification, signed routing and independent acceptance are required for a live release.

## Run tests and try the demo

```powershell
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Install the Git executable for the ignore-policy test. In a source archive it checks the exported `.gitignore` in a temporary Git repository, so the archive itself can remain free of Git metadata.

If Git converts the checkout to CRLF on Windows, use `pnpm format:check --end-of-line auto` to check formatting with the checkout's line endings.

For a local preview of discovery and artifact creation, run these deterministic, scripted scenarios.

```powershell
pnpm discovery:simulate
pnpm discovery:evaluate
pnpm artifacts:evaluate
```

The [Chromium walkthrough](docs/runbooks/m5-browser-testing.md) exercises the Studio workflow from invitation through evidence review. It uses disposable PostgreSQL, signed loopback voice events, a local WebSocket, and scripted model responses. Set `M1_TEST_DATABASE_URL` to the disposable database for PostgreSQL integration tests and the browser walkthrough. For the competition testing workflow, see the [judge testing guide](docs/judge-testing.md).

## Scope and limitations

A reviewer should compare generated drafts with the source turns before relying on them. The current workflow focuses on one interview at a time. Outbound calling, long-call continuation, and cross-interview reconciliation are outside the documented MVP.

## License and attribution

[MIT License](LICENSE) · [Third-party notices](THIRD-PARTY-NOTICES.md) · [Source provenance](release-provenance.json)
