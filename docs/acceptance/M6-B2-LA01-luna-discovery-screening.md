# M6-B2-LA01 controlled GPT-6 Luna discovery screening

**Result.** Luna returned the exact requested model ID and a valid strict-schema proposal for the synthetic supplier-onboarding turn. The diagnostic completed in 11,767.555 ms, beyond the 6,500 ms production discovery reference. The usage receipt was valid and request pricing remained unresolved.

## Source, authorization and preflight

- The clean checkout used branch `m6-b2-la01-luna-screening` at accepted main merge `b0c5c9315530a97711509567a4985490d6cf35f3`, which contains implementation head `e23681d0c0a0f8da553c04cbbaa6080c9344e28b`. The Codex-managed worktree was `C:\Users\pembe\.codex\worktrees\m6-b2-la01-luna-screening\handovr`. Node `22.19.0` and pinned pnpm `10.28.1` completed the frozen install. Git status was clean immediately before the authorized command. [Accepted PR](https://github.com/thepembeweb/handovr/pull/13) · [Merge baseline](https://github.com/thepembeweb/handovr/commit/b0c5c9315530a97711509567a4985490d6cf35f3)
- Post-merge CI #60 passed 693 repository tests, including 184 disposable PostgreSQL integrations with zero skips, four Chromium scenarios, the 24 historical discovery scenarios, three positive and eight adverse artifact scenarios, both packaging modes, and both protected durable runtime smokes. Local `pnpm test` matched the 693-test and 184-integration counts. The four focused compatibility files passed 142 tests against scripted transports. Lint, typecheck and build passed locally. Plain local formatting flagged the Windows CRLF checkout. Formatting passed locally with `--end-of-line auto` and in CI with the plain command. The historical `publication_uncertain` observation remains open. [Main CI #60](https://github.com/thepembeweb/handovr/actions/runs/48487795359) · [Lifecycle evidence](M6-B2-model-lifecycle-migration.md#baseline)
- On December 10, 2026 at approximately 06:57 UTC, the owner explicitly authorized one Luna screening request on the existing synthetic fixture with a 20-second observation window, zero retries and a USD 0.003 reserve within the USD 0.25 OpenAI ceiling. The owner separately confirmed the operator credential was the Handovr credential used in preflight. The operation used zero telephone calls, deployment actions, routing changes or live Neon operations.
- OpenAI documents `gpt-6-luna` as active and supports the Responses API, strict structured output and `reasoning.effort=none`. The catalog snapshot list contains only the alias and the deprecation schedule gives no Luna shutdown date. The retiring legacy snapshot has a January 14, 2027 shutdown. The owner reported HTTP 200 and an exact ID match from a non-chargeable metadata lookup with the Handovr credential. The owner also reported the project's Standard default tier. The metadata check used zero inference requests. [Luna catalog](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) · [Deprecations](https://developers.openai.com/api/docs/deprecations)

### Preflight expenditure and pricing

The operator's dashboard showed Default project only, so preflight used the owner-reported Handovr-only ledger. The report of USD 0.001 posted covered December 8, 2026 at 00:00 UTC through the latest available data and was received at approximately 06:56 UTC on December 10. The exact observation time and data cutoff were unavailable. Prior charges remained unresolved.

| USD item                           | Preflight amount |
| ---------------------------------- | ---------------: |
| Cumulative OpenAI ceiling          |            0.250 |
| Posted Handovr spend               |            0.001 |
| Earlier cancellation reserve       |            0.020 |
| M6-LIVE-001 reserve                |            0.020 |
| LA01 reserve                       |            0.008 |
| Total historical reserves          |            0.048 |
| Remaining preflight allowance      |        **0.201** |
| Newly authorized screening reserve |            0.003 |

OpenAI's Standard short-context rates per million tokens were USD 0.10 for uncached input, USD 0.01 for cached input, USD 0.125 for 30-minute cache writes and USD 0.50 for output. Reasoning is included in the output count and ceiling. The production request specified neither a service-tier override nor cache options, so the preflight used the owner-confirmed Standard tier and documented default 30-minute TTL. Cache writes use their own input rate. For 10,000 input and 2,200 output tokens, the no-cache-write estimate was USD 0.00210, and the conservative estimate with every input token billed as a cache write was USD 0.00235. The command received USD 0.00235 and USD 0.201 as its verified estimate and remaining allowance. The USD 0.003 reserve was an operator budget amount. [Model pricing](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) · [Reasoning accounting](https://developers.openai.com/api/docs/guides/reasoning)

### Offline request verification

| Field                     | GPT-4.1 mini | GPT-6 Luna |
| ------------------------- | -----------: | ---------: |
| Request envelope (bytes)  |        7,849 |      7,866 |
| Synthetic context (bytes) |          969 |        969 |
| Instructions (bytes)      |        2,492 |      2,492 |
| Strict schema (bytes)     |        4,025 |      4,025 |
| Output ceiling (tokens)   |        2,200 |      2,200 |
| Adapter entries           |            0 |          0 |
| Transport submissions     |            0 |          0 |

The offline commands and direct comparison of the production builder's two envelopes used the same first turn of `complete-process`, `business-process-analysis-v3` instructions and strict schema. Only the model ID and the added Luna reasoning setting differed. Local `tiktoken` 0.12.0 with `o200k_base` estimated 1,925 tokens for each complete serialized envelope, including the schema and JSON wrapper. The planning allowance left 8,075 tokens for provider framing and schema representation. Provider tokenization and framing may differ. [Evaluation runbook](../runbooks/m6-model-profile-evaluation.md#offline-verification)

## Screening result

| Field                       | Observed                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------- |
| Run ID                      | `eeed537d-d641-4a17-9ef7-87f99002054d`                                                |
| Source SHA                  | `b0c5c9315530a97711509567a4985490d6cf35f3`                                            |
| Invocation and command exit | December 10, 2026 at 06:58:52 UTC. Exit 0 at 06:59:08 UTC.                            |
| Execution mode and outcome  | `authorized_live_provider`, `ok`, no failure diagnostic                               |
| Requested model and profile | `gpt-6-luna`, `openai-6-luna-discovery-v1` version 1                                  |
| Returned model and identity | `gpt-6-luna`, `exact_match`                                                           |
| Snapshot                    | OpenAI lists the alias without a dated snapshot                                       |
| Prompt and scenario         | `business-process-analysis-v3`, first `complete-process` supplier-onboarding turn     |
| Request configuration       | Responses API, strict JSON Schema, `reasoning.effort=none`, `store=false`, zero tools |
| Envelope and output ceiling | 7,866 bytes, 2,200 output tokens                                                      |
| Limits and actual counts    | One request allowed, one adapter entry, one transport submission, zero retries        |
| HTTP and completion         | HTTP 200, body completed, provider status completed                                   |
| Structured proposal         | Valid. Last confirmed stage `proposal_schema_checked`.                                |
| Usage receipt and pricing   | Valid receipt and `unresolved` pricing attribution                                    |
| Local deadline              | Completed before the 20,000 ms deadline                                               |

The runner's allowlisted diagnostics are the source of the response evidence. The evidence retains only those redacted diagnostics.

### Response timing

The adapter recorded elapsed time on a monotonic clock. Incremental durations subtract adjacent unrounded cumulative values. Overall diagnostic elapsed time is measured from the start of diagnostic preparation.

| Stage                   | Elapsed from adapter entry (ms) | Incremental duration (ms) |
| ----------------------- | ------------------------------: | ------------------------: |
| Adapter entered         |                           0.027 |                     0.027 |
| HTTP submitted          |                          28.261 |                    28.234 |
| Response headers        |                      11,744.959 |                11,716.698 |
| Body started            |                      11,749.170 |                     4.211 |
| Body completed          |                      11,753.246 |                     4.076 |
| Response parsed         |                      11,753.786 |                     0.540 |
| Proposal schema checked |                      11,754.743 |                     0.956 |

- Overall diagnostic elapsed time was **11,767.555 ms**.
- Submission to headers took **11,716.698 ms**. The complete body transfer from headers took **8.288 ms**, envelope parsing took **0.540 ms**, and structured validation took **0.956 ms**.
- The run exceeded the 1.5-second, 3-second and 6.5-second references. It completed within the 20-second local observation window.
- The submission-to-headers interval includes factors the diagnostic cannot distinguish, including transport, admission, provider processing and buffering. Provider-side inference duration remains unknown.

### Historical comparison

| Metric                           |          GPT-4.1 mini |  GPT-6 Luna | Luna minus GPT-4.1 mini |
| -------------------------------- | --------------------: | ----------: | ----------------------: |
| Request bytes                    |                 7,849 |       7,866 |                     +17 |
| Output ceiling                   |                 2,200 |       2,200 |                       0 |
| Complete diagnostic elapsed (ms) |            15,028.007 |  11,767.555 |              −3,260.452 |
| Submission to headers (ms)       |            14,991.822 |  11,716.698 |              −3,275.124 |
| Input tokens                     |                 1,220 |       1,218 |                      −2 |
| Output tokens                    |                   509 |         724 |                    +215 |
| Estimated request cost (USD)     |             0.0013024 |     Unknown |                 Unknown |
| Structured proposal validity     |                 Valid |       Valid |              Both valid |
| Provider identity verification   | Historical limitation | Exact match | Luna verified under R01 |

Luna's elapsed time was 0.783× the historical elapsed time, a 21.7% decrease for these two samples. The requests ran under different provider conditions and model settings. A repeatable speed improvement requires more observations. The historical M6-LIVE-001 upstream timeout remains unresolved. [Historical LA01](M6-B-LA01-openai-discovery-diagnostic.md) · [M6-LIVE-001 investigation](M6-B-discovery-timeout-investigation.md)

## Post-run expenditure

The valid receipt contained 1,218 input tokens, zero cached input tokens, 724 output tokens and zero reasoning tokens. These subsets add no tokens to the reported input and output totals. The exact returned model matched. The runner did not attribute pricing and emitted no estimated micro-USD. Under R01, cache writes or a non-Standard reported tier can prevent cost attribution even with an exact match. The retained diagnostic does not identify the cause. Posted usage is tracked separately from the request estimate. [R01 accounting policy](M6-B2-R01-provider-identity-and-usage-accounting-integrity.md#receipt-admission-and-pricing)

The owner reported a refreshed Handovr-only total of **USD 0.001** in the operator chat at approximately **07:01 UTC on December 10, 2026**, for December 8 at 00:00 UTC through the latest available dashboard data. The exact dashboard observation time and data cutoff were unavailable. The reported posted change was **USD 0.000** at the dashboard precision supplied. Charge attribution remains unresolved for the screening and all three historical attempts.

| USD item                            | Post-run amount |
| ----------------------------------- | --------------: |
| Posted Handovr spend                |           0.001 |
| Posted change at reported precision |           0.000 |
| Historical reserves retained        |           0.048 |
| Screening reserve retained          |           0.003 |
| Combined unresolved reserves        |           0.051 |
| Provisional remaining allowance     |       **0.198** |

The provisional allowance is USD 0.25 minus USD 0.001 posted and USD 0.051 retained. Reconcile any delayed charges before another expenditure decision.

## Interpretation and next decision

This case establishes Handovr operability, exact model identity and strict-schema compatibility for the one synthetic request. It supplies one complete-response timing and a valid token receipt with unresolved pricing. At 11.768 seconds the current path exceeds the production discovery reference, despite completing within the diagnostic window. Production suitability, repeatable latency and caller-perceived delivery remain unverified.

**Option B — Prepare focused Luna latency optimization.** Review schema-preserving proposal compaction or a separately approved response architecture against the existing latency and quality criteria. The timing shows where the observable wait accumulated and leaves the benefit of compaction unmeasured. Keep the production deadline and model selection in place while the owner reviews the next bounded operation and the accounting outcome.

Human-adjudicated claim precision and recall, provenance, question relevance, artifact faithfulness, deployed adaptive discovery, concurrent Relay, silence closure, integrated live acceptance and release readiness all remain open. The diagnostic supplies no release approval for either Luna profile. [Discovery quality evaluation](M6-real-model-evaluation.md) · [Artifact faithfulness](M6-artifact-faithfulness.md) · [Live acceptance](../runbooks/m6-live-acceptance.md)
