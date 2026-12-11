# M6-G-LA01 owner authorization checkpoint

11 December 2026 · **Blocked.** Stage B is unauthorized and unexecuted. The accepted source and post-merge CI passed. Handovr’s project settings and the scope of the cost export are verified. The provider posting cutoff is unavailable, and the exact exported amount exceeds the approval schema’s decimal precision. The owner decision request is held until preflight passes.

## Accepted source and post-merge CI

- Fetched `origin/main` at `e9ac01a345a4322b64ee8dfbb645c70b8e05e061`. The ancestry check passed. GitHub recorded PR #30 merged into `main` at `2026-12-11T11:28:23Z`. The first parent is the accepted baseline `028c9fe7fe59b8fa09d96588983d9cd38336e588`, and the second is PR head `c9698be7d9ca1c73292969bba08ae42b7265829f`. [PR #30](https://github.com/thepembeweb/handovr/pull/30) · [Accepted merge](https://github.com/thepembeweb/handovr/commit/e9ac01a345a4322b64ee8dfbb645c70b8e05e061)
- GitHub returned CI run `48773377328` for a `push` at the exact merge SHA. Run #103 and its `validate` job completed successfully, including formatting, lint, typecheck, tests and build. [Post-merge CI](https://github.com/thepembeweb/handovr/actions/runs/48773377328)
- Local validation used a temporary export of the accepted merge with the checkpoint document. Formatting passed on an LF export. Lint, typecheck and build passed. The sandboxed Windows test run had eight failures across child-process timeouts, ACL checks, denied symlink creation and the Git-ignore check in an export without `.git`. PostgreSQL integration tests were skipped locally. The exact post-merge Linux CI run is the passing full-suite evidence.
- Reviewed the candidate and remediation reports, owner and readiness registers, and the screening, storage, Responses accounting and diagnostic code at the accepted merge. The screen requires a clean exact source SHA, a restricted approval tied to the operator and host, 24-hour pricing and posted-data freshness, a local token check, and an exclusive durable marker before its single transport entry. General diagnostic admission and release gates remain in place. The evaluation uses the strict parser and deterministic scoped application. [Candidate preparation](https://github.com/thepembeweb/handovr/blob/e9ac01a345a4322b64ee8dfbb645c70b8e05e061/docs/acceptance/M6-G-nano-discovery-candidate-preparation.md) · [Accounting and storage remediation](https://github.com/thepembeweb/handovr/blob/e9ac01a345a4322b64ee8dfbb645c70b8e05e061/docs/acceptance/M6-G-LA01-R01-accounting-and-evidence-remediation.md)

## Official lifecycle and pricing

OpenAI documentation checked on December 11, 2026 confirms that `gpt-5.4-nano-2026-03-17` is deprecated and scheduled to shut down April 1, 2027. That covers the February 17, 2027 judging support horizon. The model supports the Responses API, strict JSON Schema Structured Outputs and reasoning effort `none` (default), `low`, `medium`, `high` and `xhigh`. The documented limits are 400,000 context tokens and 128,000 output tokens. The Handovr profile `openai-5.4-nano-discovery-v1` remains evaluation-only. [Model catalog](https://developers.openai.com/api/docs/models/gpt-5.4-nano) · [Deprecation schedule](https://developers.openai.com/api/docs/deprecations) · [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

| Published pricing basis                          | Uncached input per 1M | Cached input per 1M | Output per 1M | Planning estimate |
| ------------------------------------------------ | --------------------: | ------------------: | ------------: | ----------------: |
| Global Standard                                  |              USD 0.20 |            USD 0.02 |      USD 1.25 |    USD 0.00475000 |
| Standard with the 10% regional-processing uplift |              USD 0.22 |           USD 0.022 |     USD 1.375 |    USD 0.00522500 |

The calculations use 10,000 entirely uncached input tokens and 2,200 output tokens. For the verified Global residency and Standard project default, the accepted global request endpoint yields a planning estimate of USD 0.00475000, comprising USD 0.00200000 input and USD 0.00275000 output, below the proposed USD 0.00600000 limit. The global endpoint uses no regional uplift. OpenAI also lists Nano under Flex and Batch. Batch uses a separate API. The public Fast (formerly Priority) and Ultrafast tables have no Nano rate. The accepted screen handles only global Standard and requires a compatible returned `service_tier: default`. It cannot price a regional uplift, Flex, Batch, Scale or separate cache writes. [OpenAI rates and tiers](https://developers.openai.com/api/docs/pricing.md) · [Regional processing](https://developers.openai.com/api/docs/guides/data-residency)

The planning amounts assume no separate cache-write charges. Nano has a published cached-input price and no separate published cache-write rate. Missing, positive, partial, malformed or inconsistent cache-write evidence can leave expenditure attribution unresolved. The screen retains validated usage where available and suppresses its attributable estimate when the receipt is insufficient. Actual posted expenditure requires a separate readback. [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) · [Responses accounting](https://github.com/thepembeweb/handovr/blob/e9ac01a345a4322b64ee8dfbb645c70b8e05e061/apps/api/src/discovery/openai-responses.ts)

## Project access and financial reconciliation

**Verified through project configuration.** The owner confirmed that the Personal organization’s Default project is Handovr. The project identifier matched all three populated rows of the supplied Completions Activity export and every monetary row of the project-grouped Cost export. The project’s General page showed `Global` residency and `Standard` as its default service tier. In Limits → Model usage, the current policy was **Allow all models**, and the exact snapshot `gpt-5.4-nano-2026-03-17` was listed as **Allowed**. The Activity export showed 18 historical requests at `service_tier: default` and no Nano activity. The project policy verifies configured access. The existing operator key and live inference entitlement were untested, and the model metadata `GET` was unattempted. [OpenAI project settings](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform)

The attached Cost export had blank project fields on all monetary rows. A new read-only Cost export grouped by Project and Line Item exposed matching organization and project identifiers on all 11 monetary rows and reproduced the original total exactly. The export was downloaded at approximately 12:05 UTC on December 11, 2026. The originals and full identifiers are kept out of this report. [OpenAI cost exports](https://help.openai.com/en/articles/20001072-exporting-monthly-usage-details-from-the-api-usage-dashboard)

| Reporting period in UTC      | Exact Handovr USD visible in Cost data |
| ---------------------------- | -------------------------------------: |
| Dec 8 00:00 to Dec 9 00:00   |                            0.000996800 |
| Dec 9 00:00 to Dec 10 00:00  |                            0.001302400 |
| Dec 10 00:00 to Dec 11 00:00 |                            0.001669525 |
| Dec 11 00:00 to Dec 12 00:00 |                           Blank amount |
| Total visible posted amount  |                        **0.003968725** |

| Financial evidence                                     | Result                                                                                                                                   |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Populated spend start and end                          | `2026-12-08T00:00:00Z` through `2026-12-11T00:00:00Z`, the end of the latest populated bucket                                            |
| Provider-confirmed UTC posting cutoff                  | Unavailable. The export contained no posting watermark. The final daily bucket’s blank amount provides no spend or posting confirmation. |
| Delayed or unposted expenditure                        | Unresolved, including historical A1 attribution. The higher aggregate does not establish what A1 cost.                                   |
| Increase over historical exact total                   | USD 0.000560675 on aggregate                                                                                                             |
| OpenAI cumulative acceptance ceiling                   | USD 0.25000000                                                                                                                           |
| OpenAI held reserves                                   | USD 0.05700000 kept in full, including the USD 0.00300000 A1 reserve. Any additional commitments require current verification.           |
| Provisional allowance from visible charges             | USD 0.189031275                                                                                                                          |
| Provisional allowance after the USD 0.00600 screen cap | USD 0.183031275                                                                                                                          |

The allowances deduct the full historical hold from the ceiling and the visible charges, then deduct the proposed screen cap. Both amounts remain provisional until the posting cutoff and current holds are confirmed. The accounting gate requires a current allowance of at least USD 0.00600000 and pricing and posted-data evidence within 24 hours of execution. The exact visible total and corresponding allowances require nine decimal places. The accepted approval schema requires eight for posted spend and remaining allowance. The exact figures are preserved here, with financial reconciliation and the deposit blocked pending a confirmed cutoff and a reviewed treatment of this precision difference. [Historical Handovr ledger](https://github.com/thepembeweb/handovr/blob/e9ac01a345a4322b64ee8dfbb645c70b8e05e061/docs/acceptance/M6-B4-LA01-controlled-prompt-compactness-comparison.md#owner-authorization-and-expenditure) · [OpenAI spend reporting](https://help.openai.com/en/articles/10478918-reviewing-api-usage-and-costs#review-spend) · [Accepted approval schema](https://github.com/thepembeweb/handovr/blob/e9ac01a345a4322b64ee8dfbb645c70b8e05e061/apps/api/scripts/discovery-nano-screen.mjs)

## Request and fixture

| Field                    | Accepted value                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Model and profile        | `gpt-5.4-nano-2026-03-17` · `openai-5.4-nano-discovery-v1`                                                 |
| Prompt and reasoning     | `business-process-analysis-v3` · `none`                                                                    |
| Request envelope         | Nonstreaming Responses API, strict `analyze_turn` JSON Schema, 2,200 maximum output tokens, `store: false` |
| Fixture                  | `complete-process`, turn 1, `m2-discovery-fixtures-v1`                                                     |
| Fixture SHA-256          | `f5197638bc060f782b5663f65f48dce56f4cdd45d5468cc581c64b3a706865ed`                                         |
| Request size and SHA-256 | 7,879 bytes · `60eaab9fc5033cbc9048ff75c45ec423da98216ce30075984d2e4e1e1fc1e66a`                           |

The specified offline envelope command reproduced both hashes and the 7,879-byte size. It returned zero provider submissions, no transport entry and usage `not_requested`. The working copy for the offline command was a `git archive` export of the verified merge. It had no Git metadata, so the command’s `sourceSha` was `null` and source identity came from the archive provenance. [Accepted offline evidence](https://github.com/thepembeweb/handovr/blob/e9ac01a345a4322b64ee8dfbb645c70b8e05e061/docs/acceptance/M6-G-LA01-R01-accounting-and-evidence-remediation.md)

## Operator, observer and restricted records

Operator account, operator host, independent observer, approved execution date and approved evidence destination are all pending explicit designation. The expected destination is `.m6-evaluation-records` under the designated operator’s OS home. The accepted storage code validates owner permissions, rejects unsafe paths, verifies named/open-file identity, requires exclusive record creation and synchronizes durable files. On Linux it also synchronizes the record directory and its approved root. On Windows it synchronizes files, with directory-entry durability across sudden power loss unverified. These controls were confirmed in the source. Designated-host ownership, ACLs, path safety and pending-screen status await verification. [Storage source](https://github.com/thepembeweb/handovr/blob/e9ac01a345a4322b64ee8dfbb645c70b8e05e061/apps/api/scripts/discovery-quality-storage.mjs) · [Platform durability evidence](https://github.com/thepembeweb/handovr/blob/e9ac01a345a4322b64ee8dfbb645c70b8e05e061/docs/acceptance/M6-G-LA01-R01-accounting-and-evidence-remediation.md#file-and-directory-durability)

## Owner decisions and deposit

Proposed decision terms are held for presentation after preflight passes. The owner must explicitly decide each item in writing. Existing source acceptance supplies no screening decisions. [Owner decision register](https://github.com/thepembeweb/handovr/blob/e9ac01a345a4322b64ee8dfbb645c70b8e05e061/docs/release/owner-decision-register.md)

| Proposed authorization                                                                                                                                                                                                                                                                                                                                                | Owner decision |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Exactly one nonstreaming Nano discovery request for the source and fixture above, with zero automatic retries, manual retries or fallback requests                                                                                                                                                                                                                    | Pending        |
| Absolute maximum additional expenditure of USD 0.00600                                                                                                                                                                                                                                                                                                                | Pending        |
| A maximum diagnostic observation window of 20,000 ms. Application deadline acceptance remains 6,500 ms. A completion after 6,500 ms fails that acceptance even if the longer observation captures it.                                                                                                                                                                 | Pending        |
| Designated operator account and host, independent observer, and approved execution date                                                                                                                                                                                                                                                                               | Pending        |
| Restricted retention at the approved destination of provider request identifier, exact model identity, response completion status, usage receipt, token and cache-write details, reported service tier, estimated expenditure, posted expenditure when available, UTC cutoff, attribution confidence, timing milestones and redacted deterministic application result | Pending        |

The restricted deposit is **not prepared**. The accepted schema uses fixed approval record ID `a7f2be75-53f4-4d55-837d-8f64a6355d81` for assignment `M6-G-LA01`. It requires validated owner and reconciliation references, project access and retention approval, no pending screen, matched operator and host, observer, exact source and envelope, verified global Standard pricing and ledger inputs, timestamps and bounds. Missing values preclude a valid deposit. No execution marker was created. [Accepted approval schema](https://github.com/thepembeweb/handovr/blob/e9ac01a345a4322b64ee8dfbb645c70b8e05e061/apps/api/scripts/discovery-nano-screen.mjs)

## Acceptance status

| Dimension                   | Result                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------ |
| Merged source and main CI   | Pass                                                                                 |
| Official model lifecycle    | Verified                                                                             |
| Project access              | Verified through project configuration. Existing-key inference entitlement untested. |
| Pricing basis               | Verified in project settings as Global and Standard for the accepted endpoint        |
| Financial reconciliation    | Blocked on the provider UTC posting cutoff and nine-decimal precision                |
| Held reserves               | Preserved                                                                            |
| Envelope identity           | Pass. Exact size and both hashes reproduced offline, with zero submissions.          |
| Operator and observer       | Pending                                                                              |
| Owner approval              | Pending                                                                              |
| Restricted approval deposit | Not prepared                                                                         |
| Paid inference              | 0                                                                                    |
| Stage B                     | Unauthorized and unexecuted                                                          |

Paid inference, other model inference, retries, fallbacks, artifact synthesis, telephone calls, live Relay sessions, deployments, hosted mutations, routing changes and model promotions each totaled **0** during this checkpoint.

Owner authorization checkpoint prepared. No Nano inference request was executed. Stage B remains on hold pending a separate explicit execution instruction.
