# M6-E release and submission preparation

## Disposition

Release remains blocked. M6-E prepares the offline review package within the M6 Integrated QA and submission milestone. It follows the accepted M6-D-R01 remediation for the reproduced caller-stop failures. Completing preparation does not accept the production model, live integration, hosted release or public submission.

## Baseline and competition research

PR #25 merged reviewed head `e010c446a322b4ea105ebf69bb82e3aa9a34f75d` into `ed3c682eb863cb0d0de7b6211e22625ac11b7239`. Fetched `origin/main` was identical, with no intervening diff. The specified post-merge CI succeeded for the baseline. The dedicated checkout began clean with 286 tracked text files checked out as LF, Node 22.19.0 and pnpm 10.28.1. [PR #25](https://github.com/thepembeweb/handovr/pull/25) · [Baseline CI](https://github.com/thepembeweb/handovr/actions/runs/48640639201)

The official rules, overview, Resources and FAQ were refreshed on 2026-12-10 SAST. The separate schedule shows a one-hour difference in the judging start, so plan for the earlier official rules time. The deadline, free access horizon and real-call video requirement are confirmed. Final entry-specific eligibility and authenticated form contents remain open. [Competition requirements](../release/competition-requirements.md)

## Preparation and acceptance classification

| Dimension                      | Outcome and evidence                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Official requirements research | Partial. Official sources checked. The judging start discrepancy and final entry checks remain.                                                                                            |
| README readiness               | Pass. Actual capability, local rehearsal, checks and release limits documented. [README](../../README.md)                                                                                  |
| Architecture documentation     | Pass. Lifecycle, untrusted proposals, deterministic authority, durable publication and human semantics. [Architecture](../architecture/overview.md)                                        |
| Publication security audit     | Partial. Exact baseline tree/history scan completed and matches adjudicated. Historical operational data and final public refs require decisions. [Audit](../release/publication-audit.md) |
| Dependency inventory           | Pass for the installed locked production graph. Distribution and platform notices remain open. [Inventory](../release/dependency-license-review.md)                                        |
| License decision               | Pending owner selection.                                                                                                                                                                   |
| IP and ownership clearance     | Pending owner review of contributor, employer/client, media and data rights.                                                                                                               |
| Judge instructions             | Ready as a draft with placeholders. [Judge runbook](../runbooks/m6-judge-access.md)                                                                                                        |
| Actual judge access            | Pending separately authorized funding, provisioning and verification. [Operations plan](../release/judging-operations-plan.md)                                                             |
| Demonstration script           | Ready for synthetic rehearsal and separately authorized capture. [Production package](../runbooks/m6-video-production.md)                                                                  |
| Actual demonstration video     | Pending accepted live capture and publication approval.                                                                                                                                    |
| Submission draft               | Ready for owner review and final release values. [Submission draft](../release/submission-draft.md)                                                                                        |
| Production model readiness     | Blocked for both discovery and synthesis.                                                                                                                                                  |
| Live acceptance                | Deferred execution. Overlap, audible timing and live silence evidence pending.                                                                                                             |
| Financial reconciliation       | Deferred execution. Historical reserves held.                                                                                                                                              |
| Release deployment             | Pending. Added an exact M6-E branch deployment exclusion and retained M6-D-R01 protection. [Deployment runbook](../runbooks/m6-deployment.md)                                              |
| Repository publication         | Pending owner rights, audit, license and visibility decisions.                                                                                                                             |
| Final submission               | Pending final verification, authorization and entry.                                                                                                                                       |
| Overall release readiness      | Blocked. [Readiness register](../release/release-readiness-register.md)                                                                                                                    |

## Deterministic validation

All runtime tests used scripted providers or disposable loopback PostgreSQL 17 and Chromium. The lockfile remained unchanged.

| Check                                                               | Result                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frozen dependency installation                                      | Passed with Node 22.19.0 and pnpm 10.28.1.                                                                                                                                                                                                                                                                                        |
| Format, lint, typecheck and build                                   | Passed.                                                                                                                                                                                                                                                                                                                           |
| Unit, contract and PostgreSQL integration                           | 891 tests passed across 25 files, with no skips. The first Windows run hit two five-second diagnostic timeouts while packaging was running in parallel. The full sequential rerun passed with the existing assertions and timeouts.                                                                                               |
| Chromium end-to-end                                                 | 4 of 4 passed, with no skips.                                                                                                                                                                                                                                                                                                     |
| Discovery simulation and scripted evaluation                        | Passed. The evaluation passed 8 primary, 2 transfer and both 7-case remediation groups.                                                                                                                                                                                                                                           |
| Artifact scripted evaluation and offline discovery quality manifest | Passed. No real-model verdict or usage resulted.                                                                                                                                                                                                                                                                                  |
| Standard and voice-only package inventories                         | Verified after the web build. The package inventory is recorded below.                                                                                                                                                                                                                                                            |
| Credential-free startup and packaged smoke                          | HTTP 200 from default API without configured provider credentials. The no-database packaged HTTP/signed WSS smoke and both legacy and evaluation-profile protected durable smoke paths passed. The first packaging attempt preceded the web build. The no-database invocation also required unsetting an empty database override. |
| Model readiness, dated 2026-12-10                                   | Expected policy failure (exit 1). Both configured profiles conflict with the judging horizon.                                                                                                                                                                                                                                     |
| Publication and documentation                                       | Baseline and staged candidate secret and restricted-path checks completed. The candidate retained the two adjudicated baseline matches. Final diff whitespace, relative documentation links and five Mermaid sources checked.                                                                                                     |

The voice-only package contains `admission`, `consent`, `end`, `inbound`, `status`, and `stream` under `/api/voice`. The standard package contains the same six voice entries plus health, v1 info, Studio, voice dispatch and artifact dispatch. Its static output contains the Studio HTML, application and graph JS/CSS assets, and a generated TypeScript build-info file for distribution review. The voice-only package has no Studio assets or dispatch entry points and ends its route table with a default 404.

The draft PR and exact-head GitHub Actions run hold the review head identity and result. Baseline and offline results establish preparation evidence only.

## Model, live and owner dependencies

The configured `gpt-4.1-mini-2025-04-14` retires on 14 January 2027, before the 17 February support horizon. Both discovery and artifact model selections, evaluation and promotion require separate approval. Preserve `business-process-analysis-v3`, the configured profiles, evaluation-only Luna and compaction, and disabled production streaming. Keep the existing deadlines, consent, validation and cost authority. [OpenAI deprecations](https://developers.openai.com/api/docs/deprecations) · [Model-profile evaluation](../runbooks/m6-model-profile-evaluation.md)

The owner deferred live acceptance execution and accounting reconciliation. Keep existing reserves and carry forward the live, financial and quality gates. A1, A2, B1 and B2 remain closed, and M6-B4-R02 remains Phase 2. No paid inference, paid synthesis, telephone calls, live interviews, provider deployments, hosted mutations, or publication/submission actions are part of this preparation.

## Next authorized packages

1. Resolve financial evidence and confirm publication rights in parallel.
2. Approve both workload-specific model candidates for bounded evaluation and complete human adjudication.
3. Authorize controlled live acceptance and exact deployment checks with named operators and rollback.
4. Fund and independently verify judge access, capture approved footage, then clear publication and submission for explicit owner sign-off.

[Owner decision register](../release/owner-decision-register.md) · [Release execution checklist](../release/release-execution-checklist.md)
