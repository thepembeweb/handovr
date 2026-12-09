# Local PostgreSQL validation

Use Node 22 and pnpm 10.28.1. The tests verify the supplied PostgreSQL URL is local and uses a dedicated `handovr_m1` database name. A disposable PostgreSQL 17 instance supports migration, lock, deadline and lease tests. Run the following from the M3 worktree.

```powershell
docker run --detach --rm --name handovr-m3-pg --publish 127.0.0.1::5432 --env POSTGRES_DB=handovr_m1 --env POSTGRES_HOST_AUTH_METHOD=trust postgres:17
$port = (docker port handovr-m3-pg 5432/tcp).Split(':')[-1].Trim()
$env:M1_TEST_DATABASE_URL = "postgresql://postgres@127.0.0.1:${port}/handovr_m1"
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm --silent discovery:evaluate
pnpm --silent discovery:simulate
pnpm --filter @handovr/api voice:vercel
node apps/api/scripts/smoke-vercel.mjs
git diff --check
```

The integration suite creates scratch databases on the local server and drops them after use. The test role therefore needs local database creation rights. The migration privilege test provisions a scratch role and removes it. Test credentials and trust authentication are for the loopback container. Set `M3_TIMING=1` to print scoped operation timing from the local integration suite. Scripts use provider-shaped synthetic data. The signed WebSocket tests do not call Twilio or OpenAI. Stop the local container with `docker stop handovr-m3-pg`.

To exercise the packaged durable mode, create a separate local database for the smoke, migrate it, and invoke the same bundle using a scripted OpenAI transport. The smoke refuses remote database hosts.

```powershell
docker exec handovr-m3-pg createdb -U postgres handovr_m1_m3_packaged
$env:M3_PACKAGED_DATABASE_URL = "postgresql://postgres@127.0.0.1:${port}/handovr_m1_m3_packaged"
$env:DATABASE_URL_UNPOOLED = $env:M3_PACKAGED_DATABASE_URL
pnpm --filter @handovr/api voice:operator migrate
pnpm --filter @handovr/api exec node --import tsx scripts/smoke-vercel.mjs
```

The historical evaluator uses the simulated repository. The signed local M3 case executes the same graph against PostgreSQL and tests a self-contained approval statement, a pending-delivery fragment and a deterministic caller stop. M3-R01 also exercises rejected and superseded claims, review-to-replacement progression, a valid fixture completion and signed closure during unresolved invocation. Several repository scenarios feed the accepted opaque preparation function directly. These tests do not measure semantic quality of real model output or caller experience.
