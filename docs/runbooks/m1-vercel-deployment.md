# M1 Vercel deployment

Use an owner-approved Vercel project and a dedicated Neon branch. Link the checkout to the exact project, confirm Node 22 and Fluid Compute, and record the team's plan, deployment region and stream function maximum. The supplied Build Output API package sets a 300-second WSS maximum. Use a lower cap during the first duration test. Set `VOICE_RUNTIME_MAX_SECONDS` to the verified function limit, up to 300 with this build. Leave time in the reserve for draining evidence and closing the session. Use `INTERVIEW_DEFAULT_DURATION_SECONDS` when creating the synthetic invite to request a shorter interview. `VOICE_ELIGIBILITY_CHECK_MS` defaults to 500 and controls database checks during model requests.

In the target deployment environment set `VOICE_ENABLED=true` and configure the voice entries in `.env.example`. Set `PUBLIC_BASE_URL` to the exact stable HTTPS origin, without a slash, credentials, a port or a query. Store the Twilio token, OpenAI key, pooled Neon URL, invitation verifier and dispatch bearer secret as sensitive environment values. Set `TWILIO_PHONE_NUMBER` to the already assigned number. Migration credentials stay in the operator environment. Keep preview environments isolated.

```powershell
vercel link
pnpm build
$env:M1_VERCEL_REGION = 'iad1' # Example only. Use the region selected for the Neon branch.
pnpm --filter @handovr/api voice:vercel
node apps/api/scripts/smoke-vercel.mjs
vercel deploy --prebuilt
```

Select a stable approved alias for testing. Set the canonical origin for that alias before deploying. Twilio needs unauthenticated edge access to the exact signed webhook and WSS paths. Use a dedicated synthetic project or preview whose protection permits those routes. Keep application signature checks enabled and keep the dispatch bearer secret required. Ensure the verified Vercel team and protection controls match the planned public route configuration before deploying or linking the number. Do not forward arbitrary `Host` or `X-Forwarded-*` into the signature check.

First smoke-test GET `/` and `/health` on the stable URL. POST an unsigned form to `/api/voice/inbound` and verify 403. Verify an unsigned WSS upgrade fails. For the signed deployed handshake, use the authorized inbound call procedure. Inspect deployment logs for a 101 upgrade, signed-verification outcomes and `voice_setup`. Record the actual function configuration, cold start, idle behavior and two concurrent authorized calls.

For bounded dispatch, enqueue one harmless job through the operator command. In a trusted shell that already holds the Vercel dispatch bearer variable, call the deployed route once while the browser is closed:

```powershell
Invoke-RestMethod -Uri "$env:PUBLIC_BASE_URL/api/internal/voice-dispatch" -Headers @{ Authorization = "Bearer $env:CRON_SECRET" }
```

Verify `completed: true` and the job's SQL timestamp, then repeat once to verify no pending job remains. Use GET for the Cron-compatible bearer route. Check that the deployed response stays `private, no-store`, including on a rejected invocation. Vercel can consume its own CDN directive at the proxy. For two authorized calls to a fixture job, verify the database records one completion and the edge serves neither response from cache. HEAD must not claim jobs. Retain redacted evidence. An approved schedule can invoke this same bounded route. Keep the dispatch secret configured and check the current plan cadence before enabling a schedule. Disable the test webhook in Twilio before changing the Vercel alias or rolling back the deployment.

- [Vercel CLI deployment](https://vercel.com/docs/cli/deploy)
- [Build Output API](https://vercel.com/docs/build-output-api)
- [Cron usage and timing](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)
