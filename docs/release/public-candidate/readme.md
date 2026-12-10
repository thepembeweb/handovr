# Handovr

**handovr.**

Human expertise. Captured.

Handovr interviews subject matter experts and turns their spoken knowledge into evidence-linked drafts. A Knowledge Manager sets up an interview in Studio. Signed Twilio Conversation Relay ingress uses a short-lived invitation and records consent before discovery. Models propose structured changes. Application code validates project and interview scope, turn evidence, and lifecycle before committing changes.

Studio presents the knowledge document, business rules, process workflow, knowledge graph, knowledge gap report, and interview summary, including the transcript when eligible turns are available. Reviewers can follow a claim to its supporting turn, record a decision, and explicitly regenerate affected drafts. See the [architecture overview](docs/architecture/overview.md).

## Local setup

Use Node **22.19.0** and pnpm **10.28.1**. Run from the repository root.

```powershell
corepack enable
pnpm install --frozen-lockfile
pnpm --filter @handovr/api dev
```

With voice and Studio at their default disabled settings, request `http://127.0.0.1:3001/api/health` in a second shell. The default API starts without provider credentials. [.env.example](.env.example) lists configurable settings.

Use [local Studio setup](docs/runbooks/m5-local-studio.md) from this repository root with disposable PostgreSQL 17 and a synthetic manager. [The Chromium journey](docs/runbooks/m5-browser-testing.md) exercises the real local application, signed local voice events, a loopback Relay WebSocket, scripted models, and persisted artifacts. Set `M1_TEST_DATABASE_URL` to the disposable database before running the integration or browser tests.

```powershell
pnpm --silent discovery:simulate
pnpm --silent discovery:evaluate
pnpm --silent artifacts:evaluate
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
pnpm --filter @handovr/api voice:vercel
pnpm --filter @handovr/api voice:vercel --voice-only
node apps/api/scripts/smoke-vercel.mjs --voice-only
```

The package commands generate local output. The standard package contains Studio and application routes. The separate voice-only package provides signed ingress. Keep provider credentials, user data, and invite codes out of the source repository.

## Release status

Deterministic verification uses scripted models and disposable local data. Earlier controlled synthetic staging checked admission and consent boundaries. Integrated live overlap, audible latency, silence closure and human-adjudicated real-model quality remain outstanding. The retained OpenAI snapshot is scheduled to retire before the judging support horizon. Production model selection, funding, judge access, and deployment approval remain pending. Cache-write accounting and capabilities such as outbound calling, long-session continuation, connectors, and multi-expert reconciliation are deferred.

The [local candidate license status](LICENSE-PENDING.md), [proposed third-party notices](THIRD-PARTY-NOTICES-PROPOSED.md), and [source provenance](release-provenance.json) accompany this preparation snapshot.
