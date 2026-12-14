# Handovr

Handovr is a voice-first handover tool. It interviews subject matter experts by phone and turns their knowledge into drafts that a knowledge manager can check against the conversation.

A handover checklist can explain the usual process and miss what happens when an approval is delayed or two rules conflict. Handovr asks follow-up questions, records what the caller said, and gives the next person a way to see the supporting evidence and the questions that are still open.

## How it works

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

## Run tests and try the demo

```powershell
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

For a local preview of discovery and artifact creation, run these deterministic, scripted scenarios.

```powershell
pnpm discovery:simulate
pnpm discovery:evaluate
pnpm artifacts:evaluate
```

The [Chromium walkthrough](docs/runbooks/m5-browser-testing.md) exercises the Studio workflow from invitation through evidence review. It uses disposable PostgreSQL, signed loopback voice events, a local WebSocket, and scripted model responses. Set `M1_TEST_DATABASE_URL` to the disposable database for PostgreSQL integration tests and the browser walkthrough. For the competition testing workflow, see the [judge testing guide](docs/judge-testing.md).

## Scope and limitations

The local walkthrough uses fictional data and no live telephone call. A telephone demo requires a configured voice route and provider access. A reviewer should compare generated drafts with the source turns before relying on them. The current workflow focuses on one interview at a time. Outbound calling, long-call continuation, and cross-interview reconciliation are outside the documented MVP.

## License and attribution

[MIT License](LICENSE) · [Third-party components](THIRD-PARTY-NOTICES-PROPOSED.md) · [Source provenance](release-provenance.json)
