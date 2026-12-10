# M6-B3-LA01 controlled Luna streaming latency probe

## Disposition

The single authorized request completed in **7,256.751 ms**. First generated text arrived at **3,063.517 ms** from diagnostic start. The stream closed cleanly, the returned `gpt-6-luna` matched exactly, and the strict proposal and usage receipt passed validation. Pricing attribution remained unresolved. The complete diagnostic exceeded the 6.5-second production model reference by **756.751 ms**. The timing supports preparing a schema-preserving compactness comparison under separate authorization. [Accepted streaming diagnostic](M6-B3-streaming-latency-diagnostic.md) · [Latency decision runbook](../runbooks/m6-luna-latency-optimization.md#la01-streaming-observation)

## Accepted source and authorization

| Item                                  | Evidence                                                                |
| ------------------------------------- | ----------------------------------------------------------------------- |
| Accepted main merge and execution SHA | `4bb74425f7892a28cb1098eea48049b22ed90736`                              |
| Accepted implementation head          | `fdea10734ffdbff6986dba8b13c23eeb27f0d730`                              |
| Isolated checkout                     | `C:\Users\pembe\.codex\worktrees\m6-b3-la01-streaming-probe\handovr`    |
| Branch                                | `m6-b3-la01-streaming-probe`                                            |
| Checkout status                       | Clean at creation, after preflight and immediately before the operation |
| Toolchain                             | Node 22.19.0, pinned pnpm 10.28.1, frozen install passed                |
| Main CI                               | CI #67 passed at the execution SHA                                      |

CI #67 passed 788 tests with zero skips, including 95 streaming cases and 184 disposable PostgreSQL integrations. Four Chromium scenarios, 24 historical discovery scenarios, three positive and eight adverse artifact scenarios, both packages, and the protected durable smokes with scripted legacy and Luna transports passed. The accepted R01 checks cover terminal integrity, actual entry accounting, the absolute monotonic deadline, and the diagnostic's exclusion from hosted packages. [Accepted PR #16](https://github.com/thepembeweb/handovr/pull/16) · [Post-merge CI #67](https://github.com/thepembeweb/handovr/actions/runs/48511501673) · [R01 integrity and fencing](M6-B3-R01-streaming-terminal-integrity-and-submission-fencing.md)

On December 10, 2026, the owner selected option 1, “do 1,” in the operator chat after clarifying an earlier reply. The checkpoint defined option 1 as one streaming request on the synthetic supplier-onboarding fixture, a 20-second local observation window, zero retries and a USD 0.003 planning reserve under the USD 0.25 cumulative OpenAI ceiling. The existing command was invoked once outside CI at **11:25:02.060 SAST (09:25:02.060 UTC)**. The operation recorded zero telephone calls, deployments, Twilio routing changes and live Neon operations. The cumulative Twilio ceiling remains USD 2.

## Offline verification

| Command                                                            | Outcome                                                                                                |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `discovery:envelope`                                               | 7,849 bytes, GPT-4.1 mini                                                                              |
| `discovery:envelope --profile openai-6-luna-discovery-v1`          | 7,866 bytes, non-streaming Luna                                                                        |
| `discovery:envelope --profile openai-6-luna-discovery-v1 --stream` | 7,880 bytes, streaming Luna                                                                            |
| `discovery:compaction`                                             | Eight scripted turns and two zero-invocation controls preserved gold outcomes and full simulated state |

All four commands used zero provider submissions. A structural comparison of the two Luna requests found only the addition of `"stream": true`. Local `tiktoken` 0.12.0 with the cached `o200k_base` vocabulary counted 1,930 tokens for the full streaming envelope, including the strict schema and serialized request wrapper. The strict schema alone counted 1,149 tokens. The padded 10,000-token allowance left 8,070 tokens for provider framing and schema representation. Local serialization and provider input counts have distinct origins.

The synthetic replay measured 8,755 bytes and 2,403 tokens for indented JSON, 6,328 bytes and 1,571 tokens for compact JSON, and 6,223 bytes and 1,564 tokens for compact JSON with shorter proposal-local references. The 34.6% whitespace reduction describes scripted serialization.

The four focused files passed 203 tests, including all 95 streaming cases. Synthetic transports verified post-terminal event rejection and first-receipt preservation, final transport-entry fencing and counting, zero retries, the deadline with a non-cooperative transport, suppression of late observations, exact Luna identity, invalid usage rejection, strict schema enforcement, offline defaults and rejection of live execution from CI. Windows runs hit CLI and Studio test harness timeouts at default concurrency. Serial reruns passed the focused and full sets with existing assertions and timeouts. Lint, typecheck, build and the Windows line-ending-aware format check passed locally. Hosted CI passed the default format check.

## Model access and expenditure preflight

The owner reported HTTP 200 and an exact `gpt-6-luna` ID from a non-chargeable metadata lookup with the same Handovr project credential used for the accepted non-streaming screen. The owner confirmed Standard as the project default and identified the same credential for execution. OpenAI lists Luna as active, with no published shutdown date or dated snapshot, and documents Responses streaming, strict structured outputs and reasoning effort `none`. [Luna catalog](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Deprecations](https://developers.openai.com/api/docs/deprecations) · [Streaming guide](https://developers.openai.com/api/docs/guides/streaming-responses) · [Responses request reference](https://developers.openai.com/api/reference/resources/responses/methods/create)

The Standard short-context rates per million tokens were USD 0.10 uncached input, USD 0.01 cached input, USD 0.125 for 30-minute cache writes and USD 0.50 output. The reviewed request supplies no tier or caching override. The default cache-write lifetime is 30 minutes. Reasoning consumes the output ceiling and is included in output billing. Pricing every one of the padded 10,000 input tokens as a cache write and all 2,200 output tokens at the listed rate gives **USD 0.00235**. Applying the documented 10% regional premium would give USD 0.002585. Both fit the **USD 0.003** planning reserve. [Pricing](https://developers.openai.com/api/docs/pricing) · [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) · [Reasoning accounting](https://developers.openai.com/api/docs/guides/reasoning)

The accessible dashboard showed only Default project. The owner supplied a redacted Handovr-only total of **USD 0.001** before authorization on December 10, covering December 8 at 00:00 UTC through the latest available data. The exact dashboard observation timestamp and data cutoff were unavailable. Four unresolved historical charges remained reserved. [Historical Handovr ledger](M6-B2-LA01-luna-discovery-screening.md#post-run-expenditure)

| Preflight ledger item                          |   USD |
| ---------------------------------------------- | ----: |
| Cumulative OpenAI acceptance ceiling           | 0.250 |
| Posted Handovr usage                           | 0.001 |
| Earlier cancellation reserve                   | 0.020 |
| M6-LIVE-001 reserve                            | 0.020 |
| GPT-4.1 mini diagnostic reserve                | 0.008 |
| Non-streaming Luna reserve                     | 0.003 |
| Outstanding reserves                           | 0.051 |
| Verified remaining allowance before this probe | 0.198 |
| Proposed streaming probe reserve               | 0.003 |

## Request configuration and provider result

| Item                                               | Observation                                                                |
| -------------------------------------------------- | -------------------------------------------------------------------------- |
| Run ID                                             | `879cdf58-b842-4d76-9482-1f0ab4c3bbe9`                                     |
| Requested model                                    | `gpt-6-luna`                                                               |
| Returned model                                     | `gpt-6-luna`, exact match                                                  |
| Profile and version                                | `openai-6-luna-discovery-v1`, version 1                                    |
| Prompt                                             | `business-process-analysis-v3`                                             |
| Scenario                                           | `complete-process`, first synthetic supplier-onboarding turn               |
| Request mode                                       | Responses SSE streaming, `stream: true`                                    |
| Structured output                                  | Existing strict JSON Schema                                                |
| Request options                                    | Reasoning effort `none`, `store: false`, empty tools                       |
| Envelope and output ceiling                        | 7,880 bytes, 2,200 output tokens                                           |
| Local deadline                                     | 20,000 ms absolute monotonic observation window, completed before deadline |
| Adapter entries, transport submissions and retries | 1, 1 and 0                                                                 |
| HTTP status and process result                     | HTTP 200, process exit 0                                                   |
| Last confirmed stage                               | `proposal_schema_checked`                                                  |
| Provider completion and final output text          | `completed` and output-text completion observed                            |
| Stream closure and terminal integrity              | Clean EOF, accepted terminal sequence, no trailing application failure     |
| Strict proposal and diagnostic outcome             | Valid, `ok`                                                                |
| Usage receipt and pricing attribution              | Valid, `unresolved`                                                        |
| Complete diagnostic elapsed                        | 7,256.751 ms                                                               |

The accepted terminal guard reached proposal validation after clean EOF. Only the terminal response supplied proposal authority and usage. The diagnostic retained allowlisted timing, state and accounting fields. The actual token receipt was 1,218 input, 0 cached input, 885 output and 0 reasoning tokens. Cached input and reasoning are subsets of the input and output totals. The report exposed neither the billed tier nor a reason for unresolved pricing, so the actual request cost remains unknown. [R01 terminal policy](M6-B3-R01-streaming-terminal-integrity-and-submission-fencing.md#m6-b3-001-terminal-integrity) · [R01 receipt policy](M6-B2-R01-provider-identity-and-usage-accounting-integrity.md#receipt-admission-and-pricing)

## Monotonic response-stage timing

All values are milliseconds. Cumulative measurements use the diagnostic monotonic origin. Increments use the previous observed stage. Preparation begins at the diagnostic origin. Adapter entry bounds the pre-adapter preparation interval. The optional `http_submitted` observation was present and used the retained authoritative local transport-entry timestamp.

| Stage                                   | Elapsed from diagnostic start | Increment from previous stage |
| --------------------------------------- | ----------------------------: | ----------------------------: |
| Diagnostic start and preparation origin |                         0.000 |                             — |
| Adapter entered                         |                         6.231 |                         6.231 |
| HTTP submitted                          |                         6.698 |                         0.467 |
| Response headers                        |                      2699.204 |                      2692.506 |
| First stream bytes                      |                      2700.403 |                         1.199 |
| First SSE event                         |                      2703.074 |                         2.671 |
| First nonempty output-text delta        |                      3063.517 |                       360.443 |
| Final output-text event                 |                      7164.301 |                      4100.784 |
| Terminal provider response              |                      7250.942 |                        86.642 |
| Terminal response parsed                |                      7251.324 |                         0.382 |
| Provider metadata checked               |                      7251.555 |                         0.231 |
| Stream closed                           |                      7252.172 |                         0.617 |
| Proposal validation started             |                      7252.231 |                         0.058 |
| Proposal schema checked                 |                      7253.055 |                         0.825 |
| Diagnostic completed                    |                      7256.751 |                         3.696 |

## Derived latency

| Interval                               |        ms |
| -------------------------------------- | --------: |
| HTTP submission to headers             | 2,692.506 |
| HTTP submission to first text          | 3,056.819 |
| Headers to first text                  |   364.313 |
| First text to final output text        | 4,100.784 |
| First text to terminal response        | 4,187.425 |
| Final output text to terminal response |    86.642 |
| Terminal response to stream closure    |     1.230 |
| Provider metadata validation           |     0.231 |
| Final proposal validation              |     0.825 |
| Overall diagnostic                     | 7,256.751 |

Before first text, 3,063.517 ms elapsed, or **42.22%** of total time. The remaining 4,193.234 ms accounted for **57.78%**. First text and complete validation both exceeded the 1.5- and 3-second standalone design references. First text arrived within 6.5 seconds and complete settlement exceeded that reference by 756.751 ms. The 20-second diagnostic deadline was unreached.

## Historical comparison

| Metric                                  | GPT-4.1 mini non-streaming | Luna non-streaming | Luna streaming |
| --------------------------------------- | -------------------------: | -----------------: | -------------: |
| Request bytes                           |                      7,849 |              7,866 |          7,880 |
| Output ceiling                          |                      2,200 |              2,200 |          2,200 |
| Submission to headers                   |              14,991.822 ms |      11,716.698 ms |   2,692.506 ms |
| Submission to first text                |                    Unknown |            Unknown |   3,056.819 ms |
| First text to final text                |                    Unknown |            Unknown |   4,100.784 ms |
| Terminal response from diagnostic start |         Unknown separately | Unknown separately |   7,250.942 ms |
| Complete elapsed time                   |              15,028.007 ms |      11,767.555 ms |   7,256.751 ms |
| Input tokens                            |                      1,220 |              1,218 |          1,218 |
| Output tokens                           |                        509 |                724 |            885 |
| Structured proposal                     |                      Valid |              Valid |          Valid |
| Returned model identity                 |      Historical limitation |        Exact match |    Exact match |
| Usage receipt                           |               Known counts |              Valid |          Valid |
| Pricing attribution                     |        Historical estimate |         Unresolved |     Unresolved |

The streaming diagnostic completed **4,510.804 ms earlier** than the historical Luna sample and observed headers **9,024.192 ms earlier** from local submission. Both observations are descriptive comparisons across one request per configuration under potentially different provider and network conditions. The historical non-streaming Luna pre-header interval covered 99.57% of elapsed time and provides no independent first-text timestamp. [GPT-4.1 mini diagnostic](M6-B-LA01-openai-discovery-diagnostic.md) · [Luna non-streaming screen](M6-B2-LA01-luna-discovery-screening.md)

## Post-run expenditure

After the probe the owner refreshed the Handovr-only total for December 8 at 00:00 UTC through the latest available data and reported **USD 0.001** on December 10. The exact dashboard observation time and data cutoff were unavailable. Posted spend changed by **USD 0.000 at the reported precision**. The final receipt establishes token counts. Provider charge attribution remains open and no estimate is attributed to this completed request.

| Post-run ledger item                  |   USD |
| ------------------------------------- | ----: |
| Posted Handovr usage                  | 0.001 |
| Observed change at reported precision | 0.000 |
| Retained historical reserves          | 0.051 |
| Retained streaming reserve            | 0.003 |
| Total unresolved reserves             | 0.054 |
| Provisional remaining allowance       | 0.195 |

## Interpretation and next decision

**Case B.** First text arrived at 3.064 seconds, materially before valid completion at 7.257 seconds. First-to-final text took 4.101 seconds, the largest measured interval. If other intervals held, closing the 756.751 ms gap would require saving about 18.5% of that interval. This identifies an opportunity to test output compactness. The trace groups transport, provider admission, preparation, generation and buffering across the observed phases and cannot assign a duration to any one upstream cause. The 34.6% scripted whitespace reduction supplies no live latency forecast.

The first nonempty delta may be a JSON fragment. A complete structured response was observed at the terminal event. The proposal passed validation after closure. Durable application, authoritative question selection, speech persistence, Twilio submission, synthesis and caller-audible meaningful response were outside the measured path. The upstream cause of M6-LIVE-001 stays open. [Incident record](M6-B-discovery-timeout-investigation.md)

| Option                                              | Evidence and disposition                                                                                                                                                      |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Retain complete-response Luna                       | The prior complete-response sample took 11.768 s. Quality and repeatability remain open.                                                                                      |
| Schema-preserving compactness                       | Prepare a versioned prompt-only candidate and a separately authorized matched comparison. Preserve the strict schema, qualified claims and source evidence.                   |
| Production streaming with full validation           | This trace establishes standalone protocol compatibility for one fixture. Complete timing exceeded 6.5 s and broader compatibility, latency and quality evidence remain open. |
| Deterministic acknowledgement                       | A perceived-silence benefit needs independent caller timing and interruption evidence.                                                                                        |
| Fast conversational response plus deeper extraction | Revisit if the structured path repeatedly exceeds the conversation budget. Any design needs bounded cost and a consistent question-authority model.                           |
| Other supported execution configuration             | Verify compatibility, cost and latency independently before selecting a change.                                                                                               |

Any future architecture decision must preserve consent withdrawal, caller interruption, session authority, durable evidence, claim qualification, question consistency, cancellation, idempotency and publication integrity, and account for incremental inference cost.

Final Luna selection, production streaming, statistical latency and standalone P95, caller-perceived median and P95, human-adjudicated claim precision and recall, cross-scenario provenance, question relevance, artifact faithfulness, live adaptive discovery, concurrent active Relay sessions, live silence closure, integrated Studio review and regeneration, judge access, release readiness, hackathon submission readiness and M6 live acceptance remain open. This evidence covers one provider request and the accepted offline and scripted checks.
