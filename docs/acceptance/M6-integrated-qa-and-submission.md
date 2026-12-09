# M6 integrated QA and submission

M6 resumed on 2026-12-09 SAST from main at `be5d9ced4e23b9651bb31ddf9a7f23b3d95e21dc`. This baseline includes accepted M5 merge `b6fc29f769916c552da19744f65d02adc97496a7` and the worker deadline fix in PR #9. CI #45 attempt 2 failed the PostgreSQL budget assertion. CI #47 checked out the exact close-out merge and passed the original assertion and every workflow step. [M5 merge](https://github.com/thepembeweb/handovr/pull/8) · [M5 close-out](https://github.com/thepembeweb/handovr/pull/9) · [Final baseline logs](https://github.com/thepembeweb/handovr/actions/runs/48319201419/job/148356774723)

CI #47 passed frozen install, formatting, lint, type checking, build, 560 tests with zero skips, including 164 disposable PostgreSQL integrations, and four Chromium scenarios. The historical discovery and artifact evaluations and both Vercel package smoke paths passed. These checks exercise disposable PostgreSQL 17 and scripted models. [M5 coverage](M5-handovr-studio.md)

## Provider preflight

| Provider | Observed on 2026-12-09 SAST                                                                                                                                                                                                                                                                                                                                                                                             |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel   | Historical Preview `dpl_HVfLF8REaro3eCgR58P4J2ELLfvX` was ready in `iad1`. The retained health route returned HTTP 200. It deploys historical source `fcd9d4c8690bd48544554fcf4b62c5ec3e3b8e97`. Vercel confirmed the team is on Pro, and the project uses Node 22 with an iad1 default region. The M6 preview and its runtime remain unverified.                                                                       |
| Neon     | Handovr uses PostgreSQL 17 in AWS us-east-1 on the Free plan. The existing project retains its `acceptance` branch. A separate Free project, `handovr-m6-staging`, has a fresh `staging` branch and empty `handovr` database on PostgreSQL 17.12. SQL confirmed zero user tables and no migration ledger. The staging migration and pooled runtime TLS checks are pending. The Neon connection hides setup credentials. |
| Twilio   | The assigned number still uses POST inbound and status callbacks at the M1 origin. The balance was USD 19.648. Current usage for 8–9 December UTC showed nine inbound toll-free calls, 16 minutes and USD 0.352 posted. The Relay category returned zero. M1's exact Relay charge and credit allocation exception still applies.                                                                                        |
| OpenAI   | The operator config selects `gpt-4.1-mini-2025-04-14` and its metadata was accessible. The organization costs request returned HTTP 403. Current cumulative expenditure and the remaining USD 0.25 allowance are unverified.                                                                                                                                                                                            |

Preflight added no calls, model invocations, provider deployments, migrations or routing changes. Paid tests require current usage evidence and a bounded estimate. Deployed acceptance requires an isolated preview, verified database and an authorized call setup.

## Integrated acceptance journey

```mermaid
flowchart LR
  A[Studio project and invitation] --> B[Inbound Relay call and consent]
  B --> C[Adaptive discovery and durable evidence]
  C --> D[Terminal interview and durable job]
  D --> E[Six artifacts and linked sources]
  E --> F[Review and staleness]
  F --> G[Explicit regeneration and history]
  G --> H[Trace, reload and scope verification]
```

Use the synthetic [supplier onboarding journey](../runbooks/m5-demo-journey.md) to elicit SAP duplicate checking, Finance verification, emergency exception, dual approval, 30-day expiry and unresolved enforcement ownership. Verify the actual follow-up and its durable evidence. Close the real call, dispatch generation with Studio closed, inspect six artifacts, review a consequential claim, observe staleness, regenerate and verify both versions. Reload Studio and verify trace and scope with an independent account and interview.

The deployed journey is pending. Verify expiry and invalid invitations, consent refusal and withdrawal, silence, interruption, duplicate callback, provider timeout, database unavailability, generation failure, lease expiry, uncertain publication, review conflicts, duplicate regeneration and scoped deletion in the dedicated synthetic environment.

- [Live voice results](M6-live-voice-acceptance.md) and [operator runbook](../runbooks/m6-live-acceptance.md)
- [Real-model discovery](M6-real-model-evaluation.md) and [artifact faithfulness](M6-artifact-faithfulness.md)
- [Deployment](../runbooks/m6-deployment.md), [judge access](../runbooks/m6-judge-access.md), [video](../runbooks/m6-video-production.md) and [release freeze](../runbooks/m6-release-freeze.md)

## Preliminary publication audit

Gitleaks 8.30.1 scanned 65 reachable commits and the candidate snapshot of tracked source plus these M6 documents. The two generic key matches were adjudicated as a synthetic evaluation idempotency key and a multiline match on the empty invitation verifier assignment followed by its numeric TTL. No credential was identified in those matches. Repeat the scan on the immutable release.

The pnpm audit found license declarations on all 417 package entries in the installed dependency report, including 183 in the production dependency listing. The production listing includes MPL-2.0 Lightning CSS packages. Notice review, repository-wide IP and media review, the owner's license choice and visibility approval remain pending.
