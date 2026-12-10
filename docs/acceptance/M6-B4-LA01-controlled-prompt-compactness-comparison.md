# M6-B4-LA01 controlled prompt compactness comparison

## Executive summary

**Partial on 2026-12-10 SAST.** A1, the production v3 supplier control, made one authorized request and no retries. OpenAI reported a clean completed stream, the exact Luna model, an explicit compatible service tier and valid usage. Strict extraction validation, deterministic application and restricted retention passed. The runner recorded `unresolved` pricing because the receipt reported 1,215 30-minute cache-write tokens. Its nonzero exit triggered the mandatory stop. A2, B1 and B2 were never attempted. The exercise produced no matched live pair.

## Accepted source and predecessor

| Item                            | Evidence                                                                                                         |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Accepted main and execution SHA | `13b60a23db734f988218672d914f2ffa0eb8c1fc`                                                                       |
| Source merge                    | PR #18 merged into `main` on 2026-12-10 at 11:16:55 UTC.                                                         |
| Independent source review       | M6-B4-R01 reviewed `b3f7a204cf9ad442a8cea6cb7e4047bc555f323f`. Its tree is identical to the accepted merge tree. |
| Execution checkout              | Detached at the accepted SHA, clean immediately before the only execution.                                       |
| Source CI                       | Main push CI #72 and reviewed-head CI #71 passed.                                                                |
| Evidence branch                 | `codex/m6-b4-la01-controlled-comparison`, based on accepted main.                                                |

[PR #18](https://github.com/thepembeweb/handovr/pull/18) · [Main CI #72](https://github.com/thepembeweb/handovr/actions/runs/48533802700) · [R01 CI #71](https://github.com/thepembeweb/handovr/actions/runs/48529254814) · [R01 source evidence](M6-B4-R01-restricted-evaluation-records-and-pricing-attribution-integrity.md)

M6-B3-LA01 completed one validated streaming request with 1,218 input tokens and 885 output tokens. Its billed tier, supported usage-derived cost and attributable provider charge remained unresolved. The USD 0.003 predecessor reserve remains held. Its authorization covered that probe. [Predecessor reconciliation](M6-B3-LA01-luna-streaming-probe.md#post-run-expenditure)

## Owner authorization and expenditure

Before A1 the owner explicitly accepted the unavailable provider posting cutoff, approved local restricted quality records, and authorized up to four one-request executions using `gpt-6-luna`, Standard, at a USD 0.012 cumulative maximum, with zero retries and all documented mandatory stop conditions. The approval was recorded in the operator chat on December 10. The owner had confirmed the spend export was Handovr-only and that all five historical reserves remained held with no other commitments.

| Preflight ledger item                            |        USD | Evidence                                                 |
| ------------------------------------------------ | ---------: | -------------------------------------------------------- |
| Cumulative OpenAI acceptance ceiling             | 0.25000000 | Accepted policy                                          |
| Handovr posted spend                             | 0.00340805 | Three USD Cost data rows. Owner confirmed project scope. |
| Historical cancellation reserve                  | 0.02000000 | Held                                                     |
| M6-LIVE-001 reserve                              | 0.02000000 | Held                                                     |
| GPT-4.1 mini diagnostic reserve                  | 0.00800000 | Held                                                     |
| Non-streaming Luna reserve                       | 0.00300000 | Held                                                     |
| Streaming Luna predecessor reserve               | 0.00300000 | Held                                                     |
| Total historical reserves                        | 0.05400000 | Held in full                                             |
| Other outstanding commitments                    | 0.00000000 | Owner confirmation                                       |
| Calculated allowance before LA01                 | 0.19259195 | Ceiling less posted spend and historical reserves        |
| Authorized LA01 reserve                          | 0.01200000 | USD 0.003 per slot                                       |
| Calculated allowance after full proposed reserve | 0.18059195 | Based on the confirmed preflight ledger                  |

The daily reporting intervals start December 8, 9 and 10 at 00:00 UTC. The last interval ends December 11 at 00:00 UTC. That timestamp is the bucket boundary. Provider posting completeness remained unknown and the owner explicitly accepted the limitation before A1. The exact export total rounds to USD 0.0034, the dashboard amount observed at approximately 11:58 UTC. The separate Twilio ceiling is USD 2. [Accepted expenditure policy](M6-B4-schema-preserving-prompt-compaction.md#expenditure) · [Runbook](../runbooks/m6-prompt-compaction-evaluation.md#future-authorization)

### Pricing basis and post-run reconciliation

A read-only model metadata check returned HTTP 200 and an exact `gpt-6-luna` match with the same Handovr credential at 12:23:18 UTC on December 10. The runner targets the OpenAI global API endpoint and supplies no service-tier or caching override. The project default was reported as Standard. A1 reported `default`, which the accepted runner classified as a compatible returned tier. [Runbook](../runbooks/m6-prompt-compaction-evaluation.md#future-authorization) · [Responses accounting](../../apps/api/src/discovery/openai-responses.ts)

The checked Standard short-context rates per million tokens were USD 0.10 uncached input, USD 0.01 cached input, USD 0.125 for 30-minute cache writes, and USD 0.50 output. Pricing the full padded 10,000-input allowance at the 30-minute write rate plus 2,200 output tokens gives USD 0.00235 per slot and USD 0.00940 for four. The USD 0.003 per-slot reserve covers that estimate. An applicable 10% regional premium would give USD 0.002585 per slot and USD 0.01034 for four. These are planning bounds. [Luna pricing](https://developers.openai.com/api/docs/models/gpt-6-luna#pricing) · [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)

| Post-A1 ledger item                               |         USD | Evidence                                                                                                   |
| ------------------------------------------------- | ----------: | ---------------------------------------------------------------------------------------------------------- |
| Owner-reported updated posted total               |      0.0034 | Rounded figure supplied after A1. The dashboard observation timestamp and A1 attribution were unavailable. |
| Observed posted change at that precision          |      0.0000 | The confirmed preflight export rounds to the same amount.                                                  |
| A1 usage-derived expenditure                      |  Unresolved | The accepted runner supplies no cost for positive reported cache-write usage.                              |
| A1 provider-confirmed expenditure                 | Unavailable | No attributable posted charge was supplied.                                                                |
| A1 reserve held                                   |       0.003 | Retain in full pending reconciliation.                                                                     |
| Historical plus A1 reserves held                  |       0.057 | Historical USD 0.054 plus A1 USD 0.003.                                                                    |
| Unused allocation for the three stopped slots     |       0.009 | Zero further submissions.                                                                                  |
| Calculated cumulative balance after held reserves |  0.18959195 | Uses last exact posted amount. Provisional pending A1 posting and attribution.                             |

An unchanged rounded total supplies no evidence of the actual A1 cost. The reservation covers the unresolved request. Run-level pricing confidence remains `unresolved` under R01, and there is no accepted usage-derived estimate to reconcile to billing. [R01 pricing policy](M6-B4-R01-restricted-evaluation-records-and-pricing-attribution-integrity.md#pricing-evidence)

## Execution configuration and matrix

The accepted operator entry point was `pnpm --filter @handovr/api discovery:envelope`, implemented in [discovery-envelope.mjs](../../apps/api/scripts/discovery-envelope.mjs). The existing operator environment supplied the Handovr key to the child process. A1 used the accepted runbook command with the verified first-slot amounts:

```powershell
pnpm --filter @handovr/api discovery:envelope --profile openai-6-luna-discovery-v1 --stream --prompt control --scenario complete-process --turn 1 --execute-live --confirm-owner-approval --confirm-usage-reconciled --remaining-usd 0.19259195 --verified-estimate-usd 0.00235 --retain-quality-record
```

The runner enforces one transport submission and a 20-second absolute diagnostic window. The streaming path uses direct native `fetch`, rejects redirects and has no SDK retry, application or runner retry, or fallback. The four-slot maximum and cumulative reserve are operator controls across the separate commands. Each pair is designed to match the pinned first-turn context, model profile, tool-free stream, strict schema, reasoning effort `none`, `store: false`, and 2,200-output-token ceiling. The offline parity assertion shows only `instructions` differs. Production and control use `business-process-analysis-v3`. The candidate is `business-process-analysis-v4-compact-candidate` in the operator diagnostic. The gold rubric is `m2-discovery-fixtures-v1`. [Accepted slot manifest](../runbooks/m6-prompt-compaction-evaluation.md) · [Admission and deadline guards](../../apps/api/src/discovery/diagnostic.ts) · [Pinned contexts](../../apps/api/src/discovery/diagnostic-comparison.ts)

| Slot | Scenario                    | Prompt  | Offline request bytes | Offline input-envelope tokens | Live disposition                                  |
| ---- | --------------------------- | ------- | --------------------: | ----------------------------: | ------------------------------------------------- |
| A1   | Supplier `complete-process` | Control |                 7,880 |                         1,930 | One completed request. Mandatory accounting stop. |
| A2   | Supplier `complete-process` | Compact |                 8,260 |                         1,997 | Unattempted                                       |
| B1   | `expense-approval`          | Compact |                 8,204 |                         1,987 | Unattempted                                       |
| B2   | `expense-approval`          | Control |                 7,824 |                         1,920 | Unattempted                                       |

All four offline runs reproduced the matrix using the locally cached `o200k_base` vocabulary with tiktoken 0.12.0. Each made zero provider submissions.

## A1 execution receipt

| Field                       | A1 observation                                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Application diagnostic ID   | `cdf26f32-da84-4d6b-a977-5890aba05d3c`                                                                         |
| Slot invocation window      | 12:25:01.475–12:25:15.926 UTC on December 10, 2026                                                             |
| Fixture identity            | `sha256:f5197638bc060f782b5663f65f48dce56f4cdd45d5468cc581c64b3a706865ed`, `complete-process`, turn 1          |
| Prompt                      | `business-process-analysis-v3`                                                                                 |
| Transport outcome           | HTTP 200, provider completed, clean stream closure                                                             |
| Attempts and retries        | 1 transport submission, 0 retries                                                                              |
| Model and tier              | Requested and returned `gpt-6-luna`, exact. Project default Standard, response `default`, no request override. |
| Provider request identifier | Unavailable in the redacted diagnostic receipt                                                                 |
| Strict proposal validity    | Valid                                                                                                          |
| Runner settlement           | Application outcome `continue`, process exit 1, `unresolved` pricing                                           |
| Retention                   | `retained`, with file ACL independently verified                                                               |

| Usage field                                 | A1 tokens | Basis                                                 |
| ------------------------------------------- | --------: | ----------------------------------------------------- |
| Input                                       |     1,218 | Provider receipt                                      |
| Cached input reads                          |         0 | Provider receipt                                      |
| Input outside cached reads                  |     1,218 | Input less cached reads, inclusive of cache writes    |
| 30-minute cache writes                      |     1,215 | Provider receipt                                      |
| 12-hour cache writes                        |         0 | Provider receipt                                      |
| Other input outside cached reads and writes |         3 | Derived from validated counts                         |
| Output                                      |       817 | Provider receipt                                      |
| Reasoning                                   |         0 | Provider receipt, already accounted for within output |
| Total                                       |     2,035 | Sum of the admitted input and output counts           |

| Timing interval                        | Milliseconds |
| -------------------------------------- | -----------: |
| Diagnostic start to submission         |    1,061.094 |
| Submission to headers                  |    4,107.034 |
| Submission to first output text        |    4,202.512 |
| First output text to final output text |    4,108.795 |
| Terminal response to clean closure     |        1.908 |
| Structured validation                  |        0.984 |
| Diagnostic start to completion         |    9,379.713 |

The first output text can be a JSON fragment. This standalone observation supplies no caller-audible latency measurement.

## Functional quality and restricted evidence

A1 passed the strict proposal schema and committed a deterministic `continue` application in the isolated synthetic repository. The application qualified the answer as `self_contained`, applied five claims and five gaps, and applied zero contradictions. The selected question had intent `resolve_gap`. The resulting coverage score moved from 0 to 25, which measures discovery progress.

All **5/5** proposed claims referenced the permitted source turn, and all five coverage evidence references pointed to that turn. This establishes referential validity. The pinned supplier turn has four gold claims. Human semantic scoring of claim precision and recall, completeness, qualifiers, uncertainty, gap precision, question relevance and the full safety rubric remains pending. There was no LLM-judge request. [Rubric](../runbooks/m6-prompt-compaction-evaluation.md#restricted-quality-evidence) · [Evidence specification](../../specs/05-discovery-evaluation.md)

The accepted retention helper verified the protected Windows directory before entry and checked the exclusive record around its write. A separate local check revalidated the directory and the file owner, allowlisted grants and operator full control. Exactly one record remains in the ignored directory and no restricted paths are staged or tracked. The run ID identifies the protected file and its SHA-256 is `c3b2fd80a7eb6c8fadc5fafc4bae7bc6db5780e7aa9466e43924f9b7efd3dd04`. The raw proposal and rubric template remain in local restricted storage. [R01 retention rules](M6-B4-R01-restricted-evaluation-records-and-pricing-attribution-integrity.md#restricted-records)

## Matched comparison and limitations

Reductions use `((control - candidate) / control) × 100`. The offline absolute deltas are candidate minus control.

| Matched pair | Offline byte difference | Offline byte reduction | Offline token difference | Offline token reduction |
| ------------ | ----------------------: | ---------------------: | -----------------------: | ----------------------: |
| Supplier     |                    +380 |                 −4.82% |                      +67 |                  −3.47% |
| Expense      |                    +380 |                 −4.86% |                      +67 |                  −3.49% |

Live actual-input, total-token, cost, latency and quality reductions are unavailable because neither pair completed. A1 supplies a single control observation. Caching and routing could materially affect any future comparison, and the original four-request plan would provide descriptive paired measurements.

## Stop conditions and disposition

The provider and application completed, but A1 returned pricing reason `cache_write_pricing_unresolved` and exited 1. R01 requires `reported_compatible_rates` for continuation. The operator stopped immediately, retained the A1 evidence and reserve, and made no other submissions or retries. There was no prompt, routing, configuration or application source change during this exercise. [R01 continuation rule](M6-B4-R01-restricted-evaluation-records-and-pricing-attribution-integrity.md#comparative-continuity)

| Dimension                               | Status                                      | Basis                                                                                                                              |
| --------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Operator execution compliance           | PASS                                        | One authorized attempt, zero retries, and the mandatory stop enforced.                                                             |
| Functional correctness                  | INCONCLUSIVE                                | A1 passed schema and deterministic application. Matched semantic quality and full safety remain unmeasured.                        |
| Prompt compactness                      | FAIL for offline input-envelope compactness | Bytes and local token count increased in both fixtures. Live outcome remains inconclusive.                                         |
| Financial accounting and reconciliation | BLOCKED                                     | Unresolved A1 pricing, no attributable provider charge, and full A1 reserve held.                                                  |
| Evidence retention                      | PASS                                        | One verified ACL-protected record, excluded from Git.                                                                              |
| Candidate promotion eligibility         | BLOCKED                                     | No matched live efficiency and quality evidence. Production continues to use v3 and the compact candidate remains evaluation-only. |

Independent review can inspect the redacted stop evidence and adjudicate A1 locally against the pinned rubric. Keep the A1 reserve until its charge is reconciled. Any follow-on comparison requires a separately authorized decision that addresses the accepted runner's cache-write accounting limitation. The stopped slots remain unattempted. M6 model selection, caller-perceived latency, adaptive discovery, live artifacts and Studio review, concurrent Relay, silence closure, judge access and release acceptance remain open. [Integrated acceptance](M6-integrated-qa-and-submission.md) · [Release gates](../runbooks/m6-release-freeze.md)

## Deterministic repository validation

On Node 22.19.0 and pnpm 10.28.1, frozen install, lint, typecheck, build and 692 local tests passed during preflight. The 184 database integration cases were skipped locally and ran under hosted CI. The normal Windows checkout format command reported pre-existing CRLF differences. The Windows line-ending-aware check and the default check for this report passed. Repository credential-pattern and staged path checks apply to the redacted report. [Exact baseline CI](https://github.com/thepembeweb/handovr/actions/runs/48533802700) · [Prior evidence commit CI](https://github.com/thepembeweb/handovr/actions/runs/48543746399)
