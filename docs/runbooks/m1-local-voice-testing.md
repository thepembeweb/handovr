# M1 local voice tests

Use Node 22 and the pinned pnpm version. The examples below use PowerShell. The disposable PostgreSQL container is bound to loopback and requires no provider credentials.

```powershell
pnpm install --frozen-lockfile
docker run --detach --rm --name handovr-m1-pg -e POSTGRES_DB=handovr_m1 -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1:55440:5432 postgres:17
$env:M1_TEST_DATABASE_URL = 'postgresql://postgres@127.0.0.1:55440/handovr_m1'
docker exec handovr-m1-pg pg_isready -U postgres -d handovr_m1
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm --filter @handovr/api voice:vercel
node apps/api/scripts/smoke-vercel.mjs
git diff --check
docker stop handovr-m1-pg
```

Without `M1_TEST_DATABASE_URL`, the integration suite skips and deterministic HTTP, signature, protocol and model tests still run. The integration suite applies both migrations on a fresh database and creates a separate disposable database to test upgrade from the original M1 migration. The fixture role needs permission to create this database. Tests use separate pools and actual local WebSocket connections with signed provider-shaped frames. M1-R02 uses barriers before and after setup commit, a signed callback holding the call lock, and disposable PostgreSQL lock and pool contention. The tests also verify that a late setup result never sends a greeting on a closing connection. They exercise timeout, interruption, withdrawal, disconnect and job leasing. The test URL guard requires a local database named `handovr_m1` or a suffixed variant.

For baseline UI and API development, use `pnpm dev` with `VOICE_ENABLED=false` in the ignored root `.env`. No authentication bypass exists. Simulated Twilio signatures are generated using fixture secrets in tests.
