# Studio browser testing

Start a disposable loopback PostgreSQL 17 instance using the [local runbook](m5-local-studio.md). Set `M1_TEST_DATABASE_URL` to that local database. The fixture creates and drops a separate scratch database for each Chromium scenario. Vite uses loopback port 4300 and Fastify uses 4301.

```powershell
$env:M1_TEST_DATABASE_URL = $env:DATABASE_URL
pnpm --filter @handovr/api exec playwright install chromium
pnpm test:e2e
```

Run the integrated journey in an interactive browser with:

```powershell
pnpm --filter @handovr/api test:e2e --grep browser-to-Relay --headed --debug
```

The browser signs in, creates a scoped project, adds an SME and issues a code. The test drives the existing signed admission and consent callbacks, then a real local Relay WebSocket. Scripted analysis persists canonical turns, claims, a gap and a contradiction. The protected worker runs scripted synthesis and publishes six drafts. The browser follows evidence to original transcript, checks a concurrent review conflict, authorizes regeneration, reads the historical publication and inspects execution. The failure scenario uses a scripted failed generation and checks cross-manager denial and scoped deletion. A separate Chromium case records a synthetic unresolved observation on a real job lease, verifies publication uncertainty in Studio, and then withdraws consent through the voice repository. The M4 PostgreSQL suite separately exercises real database commit acknowledgement loss.

The screenshot command accepts `STUDIO_SCREENSHOTS_DIR`. Set it to an absolute directory to retain the 14 synthetic screenshots. The invitation screenshot masks the code. Routine runs store screenshots under ignored Playwright test results. Keep credential-bearing browser storage, network captures, and raw invitation codes out of reports.

CI uses the Ubuntu 24.04 runner with the locked Playwright version. Chromium is the tested browser. Cross-browser compatibility requires separate verification. The suite uses the local application API and PostgreSQL with scripted providers.
