# M6-B4-LA01 controlled prompt compactness comparison

## Executive summary

**Blocked before the owner authorization checkpoint on 2026-12-10 SAST.** The four offline envelopes reproduced the accepted matrix and the Windows evidence destination passed the accepted ACL check. The existing Handovr credential passed the model-access check. The owner confirmed the Cost data export covers Handovr and confirmed outstanding commitments. The export provides UTC reporting intervals and no provider posting cutoff. The runbook requires a data cutoff for the expenditure checkpoint. Zero of four inference requests were attempted and zero retries occurred. The compact candidate increased both offline input-envelope measurements. Live token usage, latency, extraction quality and financial efficiency remain unmeasured.

## Accepted source and predecessor

| Item                      | Evidence                                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Fetched and accepted main | `13b60a23db734f988218672d914f2ffa0eb8c1fc`                                                                            |
| Source merge              | PR #18 merged into `main` on 2026-12-10 at 11:16:55 UTC                                                               |
| Independent source review | M6-B4-R01 reviewed head `b3f7a204cf9ad442a8cea6cb7e4047bc555f323f`. Its tree is identical to the accepted merge tree. |
| Working tree              | Clean in the isolated checkout before the offline comparison and report authoring.                                    |
| Source CI                 | Main push CI #72 and reviewed-head CI #71 passed.                                                                     |
| Evidence branch           | `codex/m6-b4-la01-controlled-comparison`, created directly from the accepted merge.                                   |

[PR #18](https://github.com/thepembeweb/handovr/pull/18) · [Main CI #72](https://github.com/thepembeweb/handovr/actions/runs/48533802700) · [R01 CI #71](https://github.com/thepembeweb/handovr/actions/runs/48529254814) · [R01 source evidence](M6-B4-R01-restricted-evaluation-records-and-pricing-attribution-integrity.md)

The M6-B3-LA01 predecessor completed one validated streaming request with 1,218 input tokens and 885 output tokens. Its returned billing tier, usage-derived cost and attributable provider charge remain unresolved in the accepted evidence. The historical USD 0.003 streaming reserve remains held with the earlier reserves. The M6-B3 authorization covered that single probe. [M6-B3-LA01 post-run reconciliation](M6-B3-LA01-luna-streaming-probe.md#post-run-expenditure)

## Authorization and expenditure

No LA01 owner authorization was received. The spend and identity requirements must be satisfied before the authorization request. The proposed USD 0.012 maximum is an unallocated reserve at this checkpoint.

| Ledger entry                                    |         USD | Evidence                                                                                                                                                                                         |
| ----------------------------------------------- | ----------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cumulative OpenAI acceptance ceiling            |       0.250 | Accepted policy                                                                                                                                                                                  |
| Historical Handovr-only posted amount           |       0.001 | Prior owner observation, with exact dashboard observation time and data cutoff unavailable                                                                                                       |
| Historical cancellation reserve                 |       0.020 | Outstanding in predecessor ledger                                                                                                                                                                |
| M6-LIVE-001 reserve                             |       0.020 | Outstanding in predecessor ledger                                                                                                                                                                |
| GPT-4.1 mini diagnostic reserve                 |       0.008 | Outstanding in predecessor ledger                                                                                                                                                                |
| Non-streaming Luna reserve                      |       0.003 | Outstanding in predecessor ledger                                                                                                                                                                |
| Streaming Luna reserve                          |       0.003 | Outstanding in predecessor ledger                                                                                                                                                                |
| Total carried-forward historical reserves       |       0.054 | Hold pending refreshed reconciliation                                                                                                                                                            |
| Historical provisional allowance                |       0.195 | Historical arithmetic only                                                                                                                                                                       |
| Fresh Handovr-only posted spend                 |  0.00340805 | Three USD rows from a Cost data export whose scope the owner confirmed as Handovr. The exact total rounds to the USD 0.0034 observed in the dashboard at approximately 11:58 UTC on December 10. |
| Other outstanding commitments                   |       0.000 | Owner confirmed none and confirmed all five historical reserves remain held.                                                                                                                     |
| Calculated balance before LA01                  |  0.19259195 | USD 0.250 less USD 0.00340805 posted and USD 0.054 held, subject to the missing provider posting cutoff.                                                                                         |
| Calculated balance after proposed reserve       |  0.18059195 | Conditional planning balance after USD 0.012.                                                                                                                                                    |
| Current authorized allowance available for LA01 |  Unverified | Arithmetic supports the reserve on reported figures. The runbook requires the dashboard data cutoff and owner authorization.                                                                     |
| LA01 usage-derived and provider-confirmed spend | Unavailable | Zero requests and no provider receipts                                                                                                                                                           |

The three daily export rows cover intervals starting December 8, 9 and 10 at 00:00 UTC. The last bucket ends December 11 at 00:00 UTC. That endpoint labels the reporting interval and establishes no posting completeness. The CSV project fields are blank, and scope is established by the owner's confirmation. The export retrieval time and provider posting cutoff were not supplied. This report records only the amounts and UTC reporting intervals.

The effective allowance is the USD 0.250 ceiling less current posted Handovr charges, outstanding reserves and other outstanding commitments, with reconciled charges counted once. The separate Twilio ceiling is USD 2. [Acceptance expenditure policy](M6-B4-schema-preserving-prompt-compaction.md#expenditure) · [Operator reconciliation](../runbooks/m6-prompt-compaction-evaluation.md#future-authorization)

### Pricing and identity

Public Standard short-context rates for `gpt-6-luna`, checked on December 10, are USD 0.10 uncached input, USD 0.01 cached input, USD 0.125 for 30-minute cache writes and USD 0.50 output, all per million tokens. At the padded 10,000 input allowance, pricing all input at the 30-minute write rate and all 2,200 output tokens at the output rate gives USD 0.00235 per slot or USD 0.00940 for four. A 10% regional-processing premium would give USD 0.002585 per slot or USD 0.01034 for four. The runbook reserves USD 0.003 per slot. These amounts are planning estimates. [Luna pricing and regional terms](https://developers.openai.com/api/docs/models/gpt-6-luna#pricing) · [OpenAI caching policy](https://developers.openai.com/api/docs/guides/prompt-caching)

The configured profile selects `gpt-6-luna`, and the request sends neither a service-tier override nor a caching override. The existing protected Handovr operator environment used in the predecessor probe supplied the project credential. A fresh read-only model metadata GET returned HTTP 200 with an exact `gpt-6-luna` match at 11:57:48 UTC on December 10. The accepted runner targets OpenAI’s global API endpoint. Standard was the previously reported project default and the owner acknowledged the settings check. The reviewed runner uses the global API hostname with no regional routing. Public Standard list rates were verified for that configuration. The effective billed tier and any provider-side accounting remain unobserved for LA01. No live receipt classification exists. R01 allows continuation only with `reported_compatible_rates`. An absent or null tier may support `assumed_default_rates` and still stops the plan. An unsupported tier or otherwise unpriceable receipt remains `unresolved`, including positive reported cache-write counts under the current accounting implementation. Posted provider charges require separate reconciliation. [R01 pricing evidence](M6-B4-R01-restricted-evaluation-records-and-pricing-attribution-integrity.md#pricing-evidence)

## Runner and matched matrix

The accepted operator entry point is `pnpm --filter @handovr/api discovery:envelope`, implemented in [discovery-envelope.mjs](../../apps/api/scripts/discovery-envelope.mjs). The [runbook](../runbooks/m6-prompt-compaction-evaluation.md#future-authorization) specifies all four live commands in order. The proposed first command, pending the prerequisites and authorization, is:

```powershell
pnpm --filter @handovr/api discovery:envelope --profile openai-6-luna-discovery-v1 --stream --prompt control --scenario complete-process --turn 1 --execute-live --confirm-owner-approval --confirm-usage-reconciled --remaining-usd $verifiedRemainingUsd --verified-estimate-usd $verifiedEstimateUsd --retain-quality-record
```

The runner checks a clean exact source SHA, matching live flags outside CI, approval and reconciliation attestations, and the per-slot estimate and available allowance bounds. The transport sends one direct native `fetch` POST with redirects rejected, a 20-second absolute diagnostic window, no SDK, no application or runner retry and no fallback. The four-slot limit and cumulative reserve are operator controls across separate invocations. Refresh both amount arguments before each slot, reconcile its receipt and stop on a mandatory condition before issuing any further request. [Admission and budget guards](../../apps/api/src/discovery/diagnostic.ts) · [Submission boundary](../../apps/api/src/discovery/diagnostic-stream.ts)

Each pair uses the identical pinned first-turn context, model profile, tool-free Responses stream, strict output schema, reasoning effort `none`, `store: false` and 2,200-output-token cap. Only `instructions` differs. Production and control use `business-process-analysis-v3`. The candidate is `business-process-analysis-v4-compact-candidate` in the operator diagnostic. The gold rubric is `m2-discovery-fixtures-v1` and the LF-normalized gold file digest is `f5197638bc060f782b5663f65f48dce56f4cdd45d5468cc581c64b3a706865ed`. [Pinned contexts and variants](../../apps/api/src/discovery/diagnostic-comparison.ts)

| Slot | Scenario                    | Prompt  | Offline request bytes | Offline input-envelope tokens | Live result |
| ---- | --------------------------- | ------- | --------------------: | ----------------------------: | ----------- |
| A1   | Supplier `complete-process` | Control |                 7,880 |                         1,930 | Unattempted |
| A2   | Supplier `complete-process` | Compact |                 8,260 |                         1,997 | Unattempted |
| B1   | `expense-approval`          | Compact |                 8,204 |                         1,987 | Unattempted |
| B2   | `expense-approval`          | Control |                 7,824 |                         1,920 | Unattempted |

The executed versions of these commands omitted all live admission and retention flags. Each reported zero submissions. The envelopes passed the request parity assertion and used the locally cached `o200k_base` vocabulary with tiktoken 0.12.0. Reversing the order for expense follows the approved matrix. [Offline commands](../runbooks/m6-prompt-compaction-evaluation.md#offline-verification-and-future-request-order)

## Token and cost analysis

Reductions use `((control - candidate) / control) × 100`. The absolute differences below are candidate minus control.

| Matched pair | Byte difference | Byte reduction | Local token difference | Local token reduction |
| ------------ | --------------: | -------------: | ---------------------: | --------------------: |
| Supplier     |            +380 |         −4.82% |                    +67 |                −3.47% |
| Expense      |            +380 |         −4.86% |                    +67 |                −3.49% |

Provider input, cached and uncached usage, output, reasoning and total tokens, request latency, usage-derived cost and provider-confirmed cost remain unavailable for all four slots. No actual-token or cost reduction can be calculated. The offline measurements cover the serialized request and are distinct from provider usage. If the comparison runs later, caching, routing and network differences can affect cost and timing. Four requests would provide two descriptive pairs with no basis for statistical significance or a production latency claim.

## Functional quality and retention

The scripted compaction replay preserved gold outcomes and full simulated state on eight eligible turns and two zero-invocation controls. At the accepted boundary, a clean terminal stream, exact model identity, validated usage where supplied and strict proposal validation precede deterministic application against an isolated fixture. The comparison reports application failure or cancellation as a failed run and preserves a scoped rejection as evidence. The local tests passed 39 comparison cases, 24 storage cases, 95 streaming cases and 62 Responses accounting cases. Live schema validity, completeness, precision, recall, grounding, uncertainty, question relevance and safety remain unassessed. [Accepted review rubric](../runbooks/m6-prompt-compaction-evaluation.md#restricted-quality-evidence) · [Deterministic application](../../apps/api/scripts/discovery-evaluation.mjs)

The accepted helper created and verified the fixed repo-local Windows evidence directory under the current operator identity, applying its protected DACL and grant allowlist. It contained zero files after preflight. Native tests exercised exclusive writes, inherited or later explicit broad access, junction rejection and permission rechecks. Git confirmed the destination is ignored and has no tracked paths. No raw responses, prompts or restricted records were retained. A future authorized slot must rerun the accepted storage checks and keep the same retention choice for each pair. [Storage boundary](../../apps/api/scripts/discovery-quality-storage.mjs) · [R01 retention rules](M6-B4-R01-restricted-evaluation-records-and-pricing-attribution-integrity.md#restricted-records)

## Validation and stop conditions

Local Node 22.19.0 and pnpm 10.28.1 were used. Frozen dependency installation, lint, typecheck, build and the deterministic suite passed. The default formatting command reported the existing CRLF checkout differences. The accepted Windows check with `--end-of-line auto` passed. Local testing ran without a PostgreSQL connection, with 692 tests passed and 184 database integration cases skipped. Main CI uses disposable PostgreSQL. [Main CI](https://github.com/thepembeweb/handovr/actions/runs/48533802700)

The accepted expenditure procedure requires a data cutoff. The dashboard and Cost data export provide reporting dates without a provider posting cutoff, so the exercise stopped before authorization. The operator environment had no project-scoped organization Costs access to independently verify the cutoff. No slots were consumed, no retries occurred and no provider configuration, application code or production routing changed. Candidate and control remain in their accepted roles. The only deliverable change is this redacted evidence report.

## Acceptance classification and next action

| Dimension                               | Status                                      | Basis                                                                                                                                                         |
| --------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Operator execution compliance           | PASS                                        | Offline preflight followed the approved order and stopped before inference.                                                                                   |
| Functional correctness                  | INCONCLUSIVE                                | Deterministic checks passed. Live extraction and human adjudication remain open.                                                                              |
| Prompt compactness                      | FAIL for offline input-envelope compactness | Both variants of both fixtures were measured. The candidate increased input bytes and local tokens in both pairs. Live input usage remains inconclusive.      |
| Financial accounting and reconciliation | BLOCKED                                     | The Handovr export total and owner-confirmed commitments support the planning balance. The posting cutoff is missing and the reserve has not been authorized. |
| Evidence retention                      | PASS for preflight                          | Windows ACL and Git exclusion were verified. No live record was created.                                                                                      |
| Candidate promotion eligibility         | BLOCKED                                     | Matched live efficiency and preserved quality remain unverified. Keep v3 authoritative and retain the candidate for evaluation only.                          |

Obtain confirmation of the UTC provider posting cutoff for the Handovr spend record. Reconcile the reserve before presenting the four named slots and retention for explicit owner approval. The authorization wording is:

> Authorize M6-B4-LA01 for a maximum of four one-request executions using gpt-6-luna, Standard service tier, with a maximum expenditure of USD $0.012, zero retries, and the documented mandatory stop conditions.

Production model selection and streaming, caller-perceived latency, live adaptive discovery, live claim-linked artifact and Studio review, concurrent Relay sessions, silence closure, judge access and release acceptance remain outside this preflight result. [Integrated M6 acceptance](M6-integrated-qa-and-submission.md) · [Release gates](../runbooks/m6-release-freeze.md)
