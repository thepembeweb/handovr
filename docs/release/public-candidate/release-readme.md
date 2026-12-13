# Handovr

Handovr conducts voice interviews with subject matter experts and turns their spoken knowledge into evidence-linked drafts. A knowledge manager sets up an interview in Studio. Signed Twilio Conversation Relay ingress accepts a short-lived invitation and records consent before discovery. Application code validates proposed changes against project scope, interview lifecycle and eligible source turns.

Studio presents a knowledge document, business rules, process workflow, knowledge graph, knowledge gap report, and interview summary, including the transcript when eligible turns are available. Reviewers can follow a claim to its source turn, record a decision, and explicitly regenerate affected drafts. [Architecture](docs/architecture/overview.md)

## Run locally

Use Node 22.19.0 and pnpm 10.28.1 from the repository root.

```powershell
corepack enable
pnpm install --frozen-lockfile
pnpm --filter @handovr/api dev
```

With voice and Studio disabled by default, open `http://127.0.0.1:3001/api/health`. [Environment settings](.env.example)

Use disposable PostgreSQL 17 for the [local Studio setup](docs/runbooks/m5-local-studio.md) and [Chromium journey](docs/runbooks/m5-browser-testing.md). The browser tests use signed local voice events, loopback Relay and scripted model responses. Set `M1_TEST_DATABASE_URL` to the disposable database before the integration or browser tests.

```powershell
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
pnpm --filter @handovr/web typecheck
pnpm --filter @handovr/api voice:vercel
pnpm --filter @handovr/api voice:vercel --voice-only
node apps/api/scripts/smoke-vercel.mjs --voice-only
```

The Studio package includes the browser app and protected API routes. The voice-only package exposes signed voice ingress. Keep deployment configuration, credentials, invitations and participant data out of source control.

## Testing and license

Read the [judge testing instructions](docs/judge-testing.md) for the testing journey. The release operator supplies verified dial-in and protected access through the official testing instructions. Local scripted tests exercise the integration with synthetic data.

[MIT License](LICENSE) · [Third-party notice inventory](THIRD-PARTY-NOTICES-PROPOSED.md) · [Source provenance](release-provenance.json)
