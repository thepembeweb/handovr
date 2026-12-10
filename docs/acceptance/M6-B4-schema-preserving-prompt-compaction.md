# M6-B4 schema-preserving prompt compaction

The accepted and effective main baseline is `5d83e969930a0c0090d68c1193e7c3ba46375e8c`. Post-merge CI #69 passed. The attached Codex worktree is `C:\Users\pembe\.codex\worktrees\m6-b4-prompt-compaction-evaluation\handovr` on branch `m6-b4-prompt-compaction-evaluation`. M6-B4 prepares the comparison offline. Actual model output and comparative latency remain pending separate owner authorization. [Accepted streaming PR](https://github.com/thepembeweb/handovr/pull/17) · [Main CI #69](https://github.com/thepembeweb/handovr/actions/runs/48517101861)

## Measured history

| Historical observation | Request bytes | Complete ms | Input tokens | Output tokens | Strict proposal |
| ---------------------- | ------------: | ----------: | -----------: | ------------: | --------------- |
| Legacy non-streaming   |         7,849 |  15,028.007 |        1,220 |           509 | Valid           |
| Luna non-streaming     |         7,866 |  11,767.555 |        1,218 |           724 | Valid           |
| Luna streaming         |         7,880 |   7,256.751 |        1,218 |           885 | Valid           |

The streaming trace reached headers 2,692.506 ms from submission and first text 3,056.819 ms from submission, or 3,063.517 ms from diagnostic start. First-to-final text took 4,100.784 ms, final text to terminal 86.642 ms, terminal to stream closure 1.230 ms and final proposal validation 0.825 ms. The result exceeded the production reference by 756.751 ms. About 57.78% of overall time followed first text. The three observations are one sample each. Provider preparation, admission, generation, buffering and transport remain partly unobserved. The upstream cause of M6-LIVE-001 remains open. [Historical streaming evidence](M6-B3-LA01-luna-streaming-probe.md)

## Prompt and request parity

The control and production default are `business-process-analysis-v3`. The operator-only `business-process-analysis-v4-compact-candidate` appends one newline and this exact instruction.

> Use concise, source-faithful statements and compact JSON. Avoid redundant wording and narrative, and unnecessary whitespace. Preserve every consequential supported fact, business rule, condition, exception, quantity, unit, negation, uncertainty and reference, as well as exact required caller excerpts. Never omit information or abbreviate authoritative identifiers for brevity.

The control instructions still govern scope, caller control, provenance, gap and claim references, contradiction relationships, coverage and question-selection inputs. The strict schema and claim-count constraints stay intact. The streaming pairs use the same model `gpt-6-luna`, profile `openai-6-luna-discovery-v1`, context and message role, `reasoning.effort=none`, `store=false`, empty tools, 2,200-token output ceiling and 20-second diagnostic deadline. The only request-body difference is `instructions`. Tests inspect the actual request given to the scripted transport and pin both production request digests. The candidate and quality tooling are absent from both Vercel bundles. [Four-slot procedure](../runbooks/m6-prompt-compaction-evaluation.md)

## Offline measurements

| Slot | Scenario           | Turn | Prompt  | Context bytes | Prompt bytes | Schema bytes | Envelope bytes | Local tokens |
| ---- | ------------------ | ---: | ------- | ------------: | -----------: | -----------: | -------------: | -----------: |
| A1   | `complete-process` |    1 | Control |           969 |        2,492 |        4,025 |          7,880 |        1,930 |
| A2   | `complete-process` |    1 | Compact |           969 |        2,871 |        4,025 |          8,260 |        1,997 |
| B1   | `expense-approval` |    1 | Compact |           913 |        2,871 |        4,025 |          8,204 |        1,987 |
| B2   | `expense-approval` |    1 | Control |           913 |        2,492 |        4,025 |          7,824 |        1,920 |

All four executions made zero provider submissions. The installed `tiktoken` 0.12.0 and cached `o200k_base` vocabulary count the serialized request, including the schema and wrapper. Provider accounting and framing can differ. A tokenizer cache miss leaves the local count unknown. The candidate adds 380 request bytes and 67 local input-envelope tokens on each fixture. Output reduction is the hypothesis for future testing. Legacy 7,849 bytes, Luna non-streaming 7,866 bytes and Luna streaming 7,880 bytes match the accepted measurements.

The compaction replay preserved eight eligible synthetic turns, two zero-invocation controls, expected failures, gold outcomes and full simulated snapshots. Indented JSON measured 8,755 bytes / 2,403 local tokens, compact JSON 6,328 / 1,571, and compact with shorter proposal-local references 6,223 / 1,564. The 34.6% token saving from whitespace applies to scripted serialization. The replay made zero provider submissions.

## Human review

The fixtures retain the original `m2-discovery-fixtures-v1` rubric. The restricted local record includes the exact SHA, fixture revision, validated proposal, synthetic evidence references, deterministic result, selected question and blank human assessments. The accepted transport terminal policy, exact model identity, usage admission and strict schema precede the review. The isolated executor still qualifies references and source evidence and enforces caller control and question authority. A schema-valid proposal can be rejected by the domain. The tests cover clean positive applications on both fixtures and a rejected out-of-scope source with no applied claims. [Rubric, retention and redaction](../runbooks/m6-prompt-compaction-evaluation.md#restricted-quality-evidence)

## Pricing attribution

The report emits `verified_profile_rates`, `identity_unverified`, `usage_absent`, `usage_invalid`, `service_tier_unverified`, `service_tier_not_supported`, `cache_write_pricing_unresolved` and `context_pricing_range_exceeded`. It includes all applicable unresolved conditions, recognized tier or `unrecognized`, field presence, validated cache-write counts and 30-minute/12-hour breakdowns when provided, and the profile range. Under the existing estimator, missing or null tier remains eligible for profile rates with otherwise supported terms. This supplies no billed-tier evidence. Valid usage is retained even when cost is unknown. Artifact accounting, durable trace shape and historical unresolved costs keep their original interpretation. [Accepted accounting policy](M6-B2-R01-provider-identity-and-usage-accounting-integrity.md) · [Responses reference](https://developers.openai.com/api/reference/resources/responses/methods/create)

## Expenditure

The historical ledger recorded USD 0.001 posted, USD 0.054 in outstanding reserves and USD 0.195 provisionally remaining against the OpenAI ceiling of USD 0.25. The separate Twilio ceiling is USD 2. Refresh posted Handovr-only spend and unresolved reserves before seeking approval. [Historical reconciliation](M6-B3-LA01-luna-streaming-probe.md#post-run-expenditure)

The Luna model card lists USD 0.10 uncached input, USD 0.01 cached input, USD 0.125 for default 30-minute writes and USD 0.50 output per million Standard short-context tokens. At 10,000 input and 2,200 output tokens, the conservative estimate is USD 0.00235 per request or USD 0.00940 for four. An applicable 10% regional premium would make the four-request estimate USD 0.01034. The proposed reserve is USD 0.003 per slot or USD 0.012 total. The reserve is a planning allowance. Verify the actual tier, cache policy, regional treatment, model access and input allowance before future authorization. [Luna rates](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Cache policy](https://developers.openai.com/api/docs/guides/prompt-caching)

## Validation

The baseline contained 788 tests. The candidate adds 43 cases, comprising 30 comparison and retention cases and 13 shared pricing cases. Local validation passed 831 tests with zero skips, including all 95 streaming regressions and 184 disposable PostgreSQL integrations. Four Chromium, 24 historical discovery, three positive and eight adverse artifact scenarios passed. The discovery simulation, four offline envelopes and compaction replay passed. The frozen install, lint, typecheck and build passed. The stock formatting command reported end-of-line differences in the Windows checkout. `pnpm format:check --end-of-line auto` passed without changing the committed file contents or CI command. The local suite ran with `--no-file-parallelism` and retained the accepted application deadlines and assertions.

Standard and voice-only package inventories, Studio anti-framing and credential-free startup checks passed. Protected durable discovery and artifact dispatch passed with both scripted legacy and Luna transports against disposable loopback PostgreSQL. The staged check found no credential patterns and `git diff --check` passed. See the draft pull request for the CI run tied to its final source commit.

## Architecture decision

Production feasibility requires a complete validated proposal within the existing **6.5-second** deadline. Conversational suitability requires a meaningful audible adaptive reply with caller-perceived median **≤2 seconds** and nearest-rank P95 **≤4 seconds**. The standalone model references remain typical **≤1.5 seconds** and P95 **≤3 seconds**. Even removing the full 4.101-second output interval from the historical streaming trace would leave about 3.156 seconds, before voice delivery. Model-stream timing cannot establish audible latency.

Lower output counts, shorter first-to-final and complete elapsed times, and preserved human quality across both pairs would justify a bounded repeatability and broader quality evaluation. Consequential evidence loss or new qualification failures reject the candidate. Little improvement closes the focused compaction investigation. Completion inside the deadline with insufficient conversational evidence calls for a separate architecture decision. Uncertain outcomes or charges stop the sequence until reconciled. [Prepared result fields](../runbooks/m6-prompt-compaction-evaluation.md#future-comparative-receipt)

| Contingency                                     | Tradeoff                                                                                                      | Evidence required                                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Complete response                               | Strong consistency and deterministic question selection put full extraction on the critical path.             | Repeatable validated completion and measured caller timing.                                     |
| Production streaming with complete validation   | Earlier observations and possible overlap still require a terminal proposal before authoritative application. | Repeated whole-response gains, interruption and terminal integrity, meaningful audible latency. |
| Fast conversational path plus deeper extraction | May reduce reply latency while creating additional cost and coordination.                                     | Consistent question authority and durable state, interruption recovery, incremental spend.      |
| Deterministic next question where supported     | Can skip inference when the application already has authority to select a question.                           | Valid turn categories, evidence and caller-control parity, progression and quality.             |
| Deterministic acknowledgement                   | May reduce perceived silence.                                                                                 | Distinct acknowledgement and meaningful-reply timing, interruption handling.                    |

Owner review of the actual comparison precedes any architecture implementation or Luna release decision.
