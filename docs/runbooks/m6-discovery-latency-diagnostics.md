# M6 discovery latency diagnostics

## Offline replay

Use the attached worktree at the branch under review and Node 22 with pinned pnpm. The envelope command needs no provider credentials or database. For the PostgreSQL tests only, set `M1_TEST_DATABASE_URL` to a disposable loopback database named `handovr_m1` or `handovr_m1_…`. The fixture creates its own temporary databases. Use synthetic evidence and no provider credentials.

```powershell
pnpm install --frozen-lockfile
pnpm --filter @handovr/api discovery:envelope
$env:M3_TIMING = "1"
pnpm --filter @handovr/api exec vitest run tests/discovery-model.test.ts
pnpm --filter @handovr/api exec vitest run tests/m3-postgres.integration.test.ts -t 'traces scripted|supplementary observation writes|attributes slow evidence|settles duration exhaustion|settles an admitted invocation'
Remove-Item Env:M3_TIMING
```

The envelope command uses the production builder and accepted scripted fixture proposals. The default and explicit `--dry-run` modes use zero network requests, including with a key present. The representative result includes 7,849 request bytes, 969 context bytes, 4,025 strict schema bytes, 2,492 instruction bytes, a 2,200 output-token ceiling and a proposed 20 s execution window. It measures UTF-8 bytes, reports context item counts, and never prints text or credentials. The regression replaces the Responses transport and sends no inference traffic. Record local sample sizes and distinguish time spent in injected waits, timeout cleanup, and SQL. Use the normal repository suite to cover the full interruption, withdrawal, shutdown, scope and accounting regressions. [Investigation report](../acceptance/M6-B-discovery-timeout-investigation.md)

## Reading the timing evidence

1. Scope reads to the synthetic project, interview, original session and turn. Use a read-only query that projects only time, state, phase, counts and scope-safe references. Inspect the operation and its canonical decision first. A missing observation can mean the optional write was not confirmed.
2. Correlate the voice trace ID and sequence with the scoped turn. `voice_final_prompt` precedes evidence persistence. `voice_sme_turn.evidenceWriteMs` measures the evidence transaction acknowledgement. The separate discovery trace is keyed to the durable operation and turn.
3. Read `operation_reserved`, `question_control_loaded`, `authority_loaded`, `context_built` and `invocation_admission` for database and context preparation. These are stage durations. `model_requested` confirms actual model port entry. A durable admission can settle with zero entries and unknown usage when the cutoff expires first. `adapter_entered` is adapter-local evidence.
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

The prepared command requires explicit live selection and every confirmation. Record the owner approval separately before setting the flags. Populate the two PowerShell variables with the verified amounts for this window and provide the project key through the operator environment.

```powershell
pnpm --filter @handovr/api discovery:envelope --execute-live --profile openai-4.1-mini-discovery-v1 --confirm-owner-approval --confirm-usage-reconciled --remaining-usd $verifiedRemainingUsd --verified-estimate-usd $verifiedEstimateUsd
```

This mode uses the first complete-process synthetic supplier-onboarding fixture, `gpt-4.1-mini-2025-04-14` and the production strict schema and prompt. It permits exactly one local request attempt, zero retries and one 20 s monotonic window from preparation through response validation. The USD 0.008 reserve is a planning amount. The same compiled application startup and tests continue to use their own production controls.

The JSON result includes the run ID, source SHA when the checkout matches it, mode, model, prompt, scenario, request bytes, output ceiling, elapsed time, actual adapter-entry count, last completed stage, allowlisted timings and status, response validation, known or unknown usage and retry count. The runner signals cancellation and stops waiting locally even if header or body promises never resolve. Pending upstream processing and charges stay unknown until reconciled. The output contains neither raw content nor credentials.

Stop after one attempt and reconcile usage without resending when the result is a timeout or otherwise uncertain. A successful request establishes operability for that synthetic input. It provides a single sample outside the voice environment. It does not establish statistical latency, caller-perceived delivery, real-model quality, artifact faithfulness, voice acceptance or release readiness. An additional comparison requires its own approved plan. [Provider pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini)

Before another approved telephone window, review the diagnostic and current quote, verify both M1 restore targets and distinct staging scopes, coordinate overlapping active intervals, and prepare meaningful caller-side timing and silence closure. Use the normal release procedure for any separately authorized deployment. [Live acceptance procedure](m6-live-acceptance.md)

Use the recorded LA01 measurement for the legacy comparison. A replacement-model comparison uses the explicit candidate profile, current prices and a new owner authorization. [Model-profile evaluation](m6-model-profile-evaluation.md)

## Future Luna streaming probe

Verify the exact reviewed SHA in a clean checkout outside CI. Offline parity and replay require no provider credentials.

```powershell
pnpm --filter @handovr/api discovery:envelope --profile openai-6-luna-discovery-v1 --stream
pnpm --filter @handovr/api discovery:compaction
```

The future probe uses the first `complete-process` supplier turn, GPT-6 Luna `openai-6-luna-discovery-v1`, `business-process-analysis-v3`, reasoning effort `none`, strict JSON and a 2,200-token ceiling. It has a single 20-second local deadline, one request, zero retries and zero telephone calls. Prepare the command only after verifying Handovr-only expenditure, reconciling posted usage and open reserves, confirming project model access and recording the applicable tier, cache-write pricing, padded input allowance and verified incremental cost. Record separate owner authorization before setting the flags. The historical Standard-tier estimate is USD 0.00235 including 30-minute cache writes, with a USD 0.003 planning reserve. The operator supplies the approved project key through the environment, plus the refreshed USD amounts below.

```powershell
pnpm --filter @handovr/api discovery:envelope --execute-live --profile openai-6-luna-discovery-v1 --stream --confirm-owner-approval --confirm-usage-reconciled --remaining-usd $verifiedRemainingUsd --verified-estimate-usd $verifiedEstimateUsd
```

Use the accepted non-streaming Luna trace as historical context. A second request requires separate authorization. Read the first-text measurement as receipt of a nonempty generated fragment. Use the successful terminal response, clean closure, identity, usage policy and schema result to assess compatibility. A trailing dispatched application event yields `stream_after_terminal`, even when provider completion is confirmed and valid usage is available. Local submission counts reflect actual transport entry, including synchronous exceptions. [R01 interpretation](../acceptance/M6-B3-R01-streaming-terminal-integrity-and-submission-fencing.md) Record any local deadline or cancellation with the last confirmed stage and reconcile unknown upstream usage before considering another probe. [M6-B3 acceptance record](../acceptance/M6-B3-streaming-latency-diagnostic.md) · [Interpretation and historical comparator](m6-luna-latency-optimization.md#decision-after-the-probe)

When interpreting the standalone result, read requested identity, `responseAccounting`, provider completion and proposal schema validity separately. Unverified identity or pricing can accompany known token counts. An invalid receipt is a rejected envelope. [R01 accounting policy](../acceptance/M6-B2-R01-provider-identity-and-usage-accounting-integrity.md)

The M6-B4 envelope accepts explicit control or compact prompt selection for two pinned streaming Luna fixtures. The pricing observation reports bounded reasons and distinguishes a compatible provider-reported tier from assumed default pricing. When requested, the diagnostic verifies the local record directory before any transport entry. The opt-in record uses the validated proposal and isolated synthetic execution. [Prompt comparison and receipt procedure](m6-prompt-compaction-evaluation.md)
