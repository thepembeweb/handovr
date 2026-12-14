# Run Studio locally

Use Node 22, pnpm 10.28.1 and disposable PostgreSQL 17. Run the following commands from the repository root.

```powershell
pnpm install --frozen-lockfile
docker run --detach --rm --name handovr-studio-pg --publish 127.0.0.1::5432 --env POSTGRES_DB=handovr_m1 --env POSTGRES_HOST_AUTH_METHOD=trust postgres:17
$studioPgPort = (docker port handovr-studio-pg 5432/tcp).Split(':')[-1].Trim()
$env:DATABASE_URL = "postgresql://postgres@127.0.0.1:$studioPgPort/handovr_m1"
$env:DATABASE_URL_UNPOOLED = $env:DATABASE_URL
pnpm --filter @handovr/api voice:operator migrate
$env:STUDIO_ADMIN_USERNAME = 'studio-manager'
$env:STUDIO_ADMIN_PASSWORD = Read-Host -MaskInput 'Enter a local synthetic password'
try { pnpm --filter @handovr/api studio:provision } finally {
  Remove-Item Env:STUDIO_ADMIN_PASSWORD
  Remove-Item Env:DATABASE_URL_UNPOOLED
}
$env:STUDIO_ENABLED = 'true'
$env:STUDIO_ORIGIN = 'http://127.0.0.1:3000'
$env:VOICE_ENABLED = 'false'
pnpm dev
```

Use a synthetic password of 15 to 128 characters. Open [Studio](http://127.0.0.1:3000/dashboard) and sign in. Provisioning the same username replaces its password and revokes its sessions. Use a second provisioned manager to verify scope separation. Projects belong to the authenticated manager who creates them.

This standalone configuration serves account and project setup. To demonstrate the interview and artifact journey locally, use the scripted browser fixture in the [browser testing runbook](m5-browser-testing.md). It starts the actual Fastify application with signed local voice events and scripted providers. Its fixture credentials and transport stay under the test entry point.

## Future deployment configuration

Enable Studio only against the reviewed migrated database and the final HTTPS browser origin. Preserve the existing verified pooled Neon URL, accepted voice duration and worker bounds, provider secrets, and separate migration/operator identity. The runtime reads the migration ledger, Studio credentials and scoped project ownership. It reads and writes session and login-limit records. Studio project setup also needs its scoped project, participant and interview operations. Follow the existing M3 runtime grants for retention, review, trace and generation. The provisioning operator alone writes Studio credentials.

Keep the private callback and worker settings outside the browser build. Authorize and verify scheduled dispatch separately from Studio. Before a live rollout, verify cookie and deep-link behavior on the targeted host, scope existing data ownership, exercise backup recovery and record the exact runtime and migration SHAs.
