# M6 discovery latency diagnostics

## Offline replay

Use the attached worktree at the branch under review and Node 22 with pinned pnpm. Set `M1_TEST_DATABASE_URL` to a disposable loopback PostgreSQL database named `handovr_m1` or `handovr_m1_…`. The fixture creates its own temporary databases. Use synthetic evidence and no provider credentials.

```powershell
pnpm install --frozen-lockfile
pnpm --filter @handovr/api discovery:envelope --dry-run
$env:M3_TIMING = "1"
pnpm --filter @handovr/api exec vitest run tests/discovery-model.test.ts
pnpm --filter @handovr/api exec vitest run tests/m3-postgres.integration.test.ts -t 'traces scripted|supplementary observation writes|attributes slow evidence|settles duration exhaustion'
Remove-Item Env:M3_TIMING
```

The envelope command uses the production builder and accepted scripted fixture proposals. It requires `--dry-run` and has no network path. It measures UTF-8 bytes, reports context item counts, and never prints text or credentials. The regression replaces the Responses transport and sends no inference traffic. Record local sample sizes and distinguish time spent in injected waits, timeout cleanup, and SQL. Use the normal repository suite to cover the full interruption, withdrawal, shutdown, scope and accounting regressions. [Investigation report](../acceptance/M6-B-discovery-timeout-investigation.md)

## Reading the timing evidence

1. Scope reads to the synthetic project, interview, original session and turn. Use a read-only query that projects only time, state, phase, counts and scope-safe references. Inspect the operation and its canonical decision first. A missing observation can mean the optional write was not confirmed.
2. Correlate the voice trace ID and sequence with the scoped turn. `voice_final_prompt` precedes evidence persistence. `voice_sme_turn.evidenceWriteMs` measures the evidence transaction acknowledgement. The separate discovery trace is keyed to the durable operation and turn.
3. Read `operation_reserved`, `question_control_loaded`, `authority_loaded`, `context_built` and `invocation_admission` for database and context preparation. These are stage durations. `model_requested` indicates executor dispatch after durable admission. `adapter_entered` is adapter-local evidence.
4. Read `http_submitted`, `http_headers`, `http_body_started`, `http_body_completed`, `response_parsed` and `proposal_schema_checked` in index order. Their elapsed times are cumulative from adapter entry. Submission means a local fetch call, headers confirm a response, and first body bytes do not establish completion. For a local deadline during transfer look for `model_aborted` with `body_deadline` and the last observed stage. A timeout without headers does not establish either provider receipt or a connection fault. Parsing is synchronous after the 128 KiB bound, and JavaScript scheduling can affect deadline observation.
5. Read `proposal_checked` and the application stages for deterministic authority and domain checks. `decision_settled` measures the canonical receipt separately from `turn_finished`, which measures the graph alone. Socket `voice_discovery_diagnostics_write` includes the optional trace and usage waits. Confirm durations using monotonic elapsed fields and use timestamps only to align systems. The SQL observation row timestamp is the write time.
6. Use `voice_assistant_persisted` and `voice_first_text` for persistence and WebSocket submission. Neither measures audible delivery. Record caller speech-end and first meaningful audible reply independently and label any acknowledgement separately. Collect failed and interrupted turns too.
7. Never infer zero tokens or no charge from an unknown usage receipt. A confirmed partial response or local abort does not establish billable completion. Record allowlisted outcome, phase, HTTP status where available and known token counts. A provider request identifier belongs only in restricted diagnostic evidence. Exclude response bodies, transcripts, secrets and provider error text.

## Package verification

From a clean checkout of the SHA under review, run the standard web build, the standard Build Output v3 package and the voice-only build. The two artifacts have separate locations. A clean checkout avoids incidental files from an earlier run.

```powershell
pnpm build
pnpm --filter @handovr/api voice:vercel
pnpm --filter @handovr/api voice:vercel --voice-only
node apps/api/scripts/smoke-vercel.mjs --voice-only
```

The standard package is `.vercel/output`. Smoke verifies Studio's existing anti-framing policy before the filesystem and deep-link rewrite. The isolated package is `.vercel/voice-only-output`. It contains only six voice functions, requires durable mode with `STUDIO_ENABLED=false`, `VOICE_MAX_MODEL_REQUESTS=5` and `DEPLOYMENT_SESSION_MAX_SECONDS=160`, and denies unrelated paths and methods. Smoke checks the manifest, deadlines, inventory and startup guard. The historical voice and Studio deploy both used `5c4838d085242e956a65d7e59f2c8a34c3fc5148`. The matched build is a reproducible equivalent isolation manifest. Vercel's deployed inventory and recorded settings describe the historical deployment. [Deployment and route procedure](m6-deployment.md#staging-only-twilio-ingress)

To exercise durable mode, create a separate disposable loopback `handovr_m1_m3_packaged` database, set `M3_PACKAGED_DATABASE_URL` and `DATABASE_URL_UNPOOLED` to that target, and run these existing packages. The smoke replaces the provider transport and uses synthetic credentials automatically.

```powershell
pnpm --filter @handovr/api voice:operator migrate
pnpm --filter @handovr/api exec node --import tsx scripts/smoke-vercel.mjs --voice-only
```

## Proposed one-request diagnostic

Execution requires explicit owner authorization. Obtain a current Handovr-only OpenAI total, reconcile pending run 3 usage and historical reserves, verify at least USD 0.008 remains under the USD 0.25 ceiling, and confirm the pinned model and list prices. Recheck that the chosen fixture fits a conservatively padded allowance of 10,000 uncached input tokens using a locally installed compatible tokenizer with an allowance for schema and provider framing. Published list rates are USD 0.40 per million input tokens and USD 1.60 per million output tokens. Abort preflight if usage, rates, model availability or the input budget cannot be verified.

The proposed plan permits exactly one request with zero automated retries and one 20 s observation window. Use only the first complete-process supplier-onboarding fixture from `discovery:envelope`. It sends 7,849 bytes using the pinned strict schema and prompt with 2,200 maximum output tokens. Use the production adapter from the reviewed SHA in an isolated process. Supply a 20 s abort controller or standalone timeout and an outer bounded wait. Use server-held credentials and keep the invocation outside standard startup and CI. No telephone, live interviews, migrations, Twilio administration or deployment is needed.

Record a monotonic adapter trace through fetch, headers, first body bytes, body completion, parsing and schema validation. Keep allowlisted HTTP status, known usage and provider request reference if safely available. Record time relative to the 6.5 s production reference point. A diagnostic completion after that point cannot satisfy voice latency acceptance. Even a quick result is a single sample outside the voice environment. If the request times out, settle with an unknown external outcome and reconcile usage without requesting again. Any comparison request requires independent inclusion in a separately approved plan. [Provider pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini)

Before another approved telephone window, review the diagnostic and current quote, verify both M1 restore targets and distinct staging scopes, coordinate overlapping active intervals, and prepare meaningful caller-side timing and silence closure. Use the normal release procedure for any separately authorized deployment. [Live acceptance procedure](m6-live-acceptance.md)
