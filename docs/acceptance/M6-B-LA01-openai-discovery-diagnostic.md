# M6-B-LA01 single-request OpenAI discovery diagnostic

**Status: Diagnostic complete.** The authorized request returned a valid proposal. The project dashboard has yet to identify its posted charge.

## Source and CI

- Diagnostic checkout and remote `main` both resolved to `f35a121df0b5b6f91db7d8402c25af2ef7b0ede4`. Remote `main` had zero intervening commits. The merge contains the accepted implementation `04fffffca1c3253476b8bec57f6f67097980306c` and has the same Git tree. The isolated detached checkout was clean before the offline run. [Merged PR #11](https://github.com/thepembeweb/handovr/pull/11)
- Post-merge CI #55 completed successfully on the diagnostic SHA. The validation job passed 607 tests, including 179 disposable PostgreSQL integrations with zero skips, and four Chromium scenarios. It also passed all 24 historical discovery scenarios, three positive and eight adverse artifact scenarios, the default offline envelope command, both packaging modes and the packaged durable smoke. The repository tests include the standalone deadline and production pre-invocation regressions. [CI #55](https://github.com/thepembeweb/handovr/actions/runs/48397209694) · [Validation job](https://github.com/thepembeweb/handovr/actions/runs/48397209694/job/148636771908)
- Node `22.19.0` and pinned pnpm `10.28.1` completed the frozen install. Local lint, typecheck, build and all 607 tests passed, including 179 integrations on disposable loopback PostgreSQL 17 with zero skips. Plain `pnpm format:check` flagged the Windows Git checkout’s CRLF line endings. The same check passed locally with `--end-of-line auto`, and the unmodified command passed in CI.

## Offline envelope and proposed configuration

The reviewed `pnpm --filter @handovr/api discovery:envelope` default invocation reported `offline_dry_run` with run ID `968481d1-a046-465b-87d6-d65577e11f4b` and 185.9 ms of local elapsed time. All expected envelope measurements matched. [Diagnostic runbook](../runbooks/m6-discovery-latency-diagnostics.md)

| Field                             | Observed                                                     |
| --------------------------------- | ------------------------------------------------------------ |
| Model and prompt                  | `gpt-4.1-mini-2025-04-14` and `business-process-analysis-v3` |
| Scenario                          | `complete-process`, first synthetic supplier-onboarding turn |
| Complete request                  | 7,849 UTF-8 bytes                                            |
| Context                           | 969 UTF-8 bytes                                              |
| Strict structured response schema | 4,025 UTF-8 bytes                                            |
| Instructions                      | 2,492 UTF-8 bytes                                            |
| Output ceiling                    | 2,200 tokens                                                 |
| Adapter entries                   | 0                                                            |
| HTTP transport entry              | False                                                        |
| Provider usage                    | Not requested                                                |

The proposed live configuration uses the same production request builder, with one model request, a 20-second absolute local observation window, zero retries, zero phone calls and USD 0 Twilio expenditure. Deployment, Twilio routing and live Neon are outside the authorized scope. The open production incident retains its existing 6.5-second deadline. [Production adapter](../../apps/api/src/discovery/model-adapter.ts) · [Reviewed operator runner](../../apps/api/src/discovery/diagnostic.ts)

## Expenditure and owner authorization

The Spend dashboard was checked at **2026-12-09 21:07:28 UTC** for December 8–9 UTC. The accessible view showed the Default project and attributed spend only to an unrelated key. That view did not verify Handovr-only spend. The USD 0.001 in the earlier acceptance record predates M6-LIVE-001. [OpenAI Spend dashboard](https://platform.openai.com/analytics/spend) · [Historical spend and incident evidence](M6-B-discovery-timeout-investigation.md#spend-and-next-decision)

The owner confirmed they had just checked the Handovr-only Spend dashboard. The observation time is approximately 2026-12-09 21:11 UTC, based on that confirmation in this chat. The USD 0.001 total covers 2026-12-08 00:00 UTC through the latest available data. Charge attribution for both prior attempts remains unresolved. The owner confirmed both reserves should be retained. The remaining allowance is USD 0.209 after subtracting USD 0.001 in posted spend and USD 0.040 in reserves from the USD 0.25 ceiling.

| Item                              | Amount or status                                                                                    |
| --------------------------------- | --------------------------------------------------------------------------------------------------- |
| Cumulative OpenAI ceiling         | USD 0.25                                                                                            |
| Current posted Handovr-only spend | USD 0.001, confirmed by the owner.                                                                  |
| Earlier canceled request          | USD 0.020 historical reserve pending attribution                                                    |
| M6-LIVE-001                       | USD 0.020 provisional reserve for the separate Run 3 attempt                                        |
| Combined outstanding reserves     | USD 0.040. Both retained per owner confirmation.                                                    |
| Verified remaining allowance      | USD 0.209 after reserves, above the required USD 0.008.                                             |
| Owner authorization reference     | Explicit approval in the operator chat, 2026-12-09 at approximately 21:12 UTC. See execution below. |

The Run 3 reserve uses the existing 40,000-token maximum-context planning assumption and full 2,200-token output ceiling. At current list rates that estimates USD 0.01952, rounded up to USD 0.020. Run 3 recorded one discovery timeout and zero synthesis attempts. The earlier USD 0.20 allocation covered a planned call window. Release any reserve whose corresponding charge is conclusively included in the posted total. [Run 3 expenditure and timeout](M6-live-voice-acceptance.md#controlled-run-3-outcome)

### Incremental estimate for LA01

OpenAI lists USD 0.40 uncached input, USD 0.10 cached input and USD 1.60 output per million tokens. The pinned snapshot is deprecated with shutdown scheduled for 2027-01-14. The prior acceptance record confirms that the project key could retrieve the model metadata then. Fresh project access was unverified in this preflight. [OpenAI model pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini) · [Deprecation schedule](https://developers.openai.com/api/docs/deprecations) · [Earlier metadata check](M6-real-model-evaluation.md)

Local `tiktoken` 0.12.0 with `o200k_base` counted 445 instruction tokens, 231 context tokens and 1,149 tokens for the serialized schema. It counted **1,925 tokens** across the complete serialized request, including the schema and JSON wrapper. The tokenizer used the same first-turn context and production request builder as the reviewed runner. The planning input allowance is 10,000 uncached tokens, including 8,075 tokens of headroom beyond the full serialized count for provider framing and schema representation. These counts estimate input size locally. Provider billing may use different framing.

With the full 2,200 output-token ceiling and zero assumed cache savings, the estimated maximum is `(10000 × 0.40 + 2200 × 1.60) / 1000000` = **USD 0.00752**. The planning reserve is **USD 0.008**. The reserve is an operator budget allowance. Provider charges follow metered usage.

## Provider execution and timing

The owner explicitly authorized this single diagnostic in the operator chat on 2026-12-09 at approximately 21:12 UTC, with a USD 0.008 reserve, a 20-second local window, zero retries and zero telephone calls. The authorization excluded deployments, routing changes and live Neon changes. The clean checkout was reverified immediately before invocation. The reviewed command was invoked once, at 21:13:13 UTC.

| Field                               | Observed                                                     |
| ----------------------------------- | ------------------------------------------------------------ |
| Run ID                              | `09fb8cab-457c-475d-953e-68142f763be3`                       |
| Exact source SHA                    | `f35a121df0b5b6f91db7d8402c25af2ef7b0ede4`                   |
| Mode                                | `authorized_live_provider`                                   |
| Model and prompt                    | `gpt-4.1-mini-2025-04-14` and `business-process-analysis-v3` |
| Scenario                            | `complete-process`, first synthetic supplier-onboarding turn |
| Request envelope and output ceiling | 7,849 bytes, 2,200 output tokens                             |
| Process status                      | Exit 0                                                       |
| Adapter entries and retries         | 1 adapter entry, 0 retries                                   |
| Transport entry                     | Confirmed                                                    |
| HTTP status and completion          | HTTP 200, headers and complete body confirmed                |
| Last observed model stage           | `proposal_schema_checked`                                    |
| Outcome and diagnostic category     | `ok`, no failure diagnostic                                  |
| Response validity                   | `valid`                                                      |
| Local deadline outcome              | Completed within the 20-second observation window            |

**Overall diagnostic elapsed time was 15,028.007 ms.** The table uses the adapter's monotonic clock. Incremental durations are differences of the unrounded cumulative observations.

| Stage            | Elapsed from adapter entry | Incremental duration | Evidence                                  |
| ---------------- | -------------------------: | -------------------: | ----------------------------------------- |
| Adapter entered  |                   0.046 ms |             0.046 ms | Adapter entered                           |
| HTTP submitted   |                  18.991 ms |            18.945 ms | Local HTTP transport invoked              |
| Response headers |               15010.813 ms |         14991.822 ms | HTTP 200 confirmed                        |
| Body started     |               15012.945 ms |             2.133 ms | First nonempty chunk observed             |
| Body completed   |               15016.290 ms |             3.345 ms | Complete body read                        |
| Response parsed  |               15016.534 ms |             0.244 ms | Provider envelope JSON parsed             |
| Proposal checked |               15017.637 ms |             1.103 ms | Strict structured proposal schema checked |

## Usage and expenditure reconciliation

The runner confirmed 1,220 input tokens and 509 output tokens. The redacted result omitted the cached input count. At the verified uncached input and output rates, the estimated charge is `(1220 × 0.40 + 509 × 1.60) / 1000000` = **USD 0.0013024**, matching the runner's estimate. The project ledger is the source for posted charges. [OpenAI model pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini)

The owner reported a refreshed Handovr-only total of **USD 0.001** for the same UTC date range in this chat at approximately **21:14 UTC** on December 9. The precise dashboard observation time and data cutoff were unavailable. The reported posted total showed **USD 0.000 change**. Attribution of the diagnostic and the prior two requests remains unresolved. Keep the two historical reserves totaling USD 0.040 and the full USD 0.008 LA01 reserve, for **USD 0.048** outstanding. The remaining allowance after those holds is **USD 0.201**, calculated as USD 0.25 minus USD 0.001 posted minus USD 0.048 reserved.

## Interpretation

**Case C.** The representative request returned a schema-valid response within the 20-second diagnostic window. The standalone completion was roughly 8.528 seconds past the 6.5-second production reference point. The 14,991.822 ms between local HTTP submission and response headers accounts for nearly all elapsed time. The body completed 5.478 ms after headers, then JSON parsing and proposal checks finished in another 1.347 ms. The long interval before headers combines networking, provider admission and processing, and any complete-response buffering before headers. These observations cannot apportion that interval or explain the original M6-LIVE-001 timeout.

The response used 509 of the allowed 2,200 output tokens. More evidence is needed to determine whether proposal size, strict schema preparation, or model generation materially contributed. The measured local body transfer and validation offer little opportunity to recover the observed delay. Retain the complete-response path pending further measurement. Consider schema-preserving prompt or proposal compaction only if a separately bounded comparison can test its effect. An alternative response path would need its own evidence and preservation of complete-proposal validation.

M6-LIVE-001 remains a 6,503.3 ms local timeout with a canonical failure decision, unavailable upstream completion and billing, no successful adaptive response or structured claims, and six fallback artifacts produced without model synthesis. One successful standalone sample leaves statistical provider latency, live voice median and P95, caller-perceived speed, claim precision and recall, artifact faithfulness, deployed adaptive discovery, concurrent Relay, silence closure and integrated release readiness open. [Original incident](M6-B-discovery-timeout-investigation.md) · [Live acceptance gates](M6-live-voice-acceptance.md)

## Next decision

**Option B — Propose one separately authorized repeat.** After reconciling pending spend, consider one identical synthetic request in the same operator environment to check whether a completion beyond 6.5 seconds and a dominant submission-to-headers interval recur. Use the same pinned model, prompt, strict schema, 2,200 output-token ceiling, 20-second local window and zero retries. The estimated maximum is USD 0.00752 with a USD 0.008 reserve at the verified rates. This comparison would test repeatability. Separating provider processing from network and response buffering would require additional evidence. Any repeat requires fresh budget verification and separate owner authorization.
