# M6 integrated QA and submission

M6 resumed on 2026-12-09 SAST from main at `be5d9ced4e23b9651bb31ddf9a7f23b3d95e21dc`. This baseline includes accepted M5 merge `b6fc29f769916c552da19744f65d02adc97496a7` and the worker deadline fix in PR #9. CI #45 attempt 2 failed the PostgreSQL budget assertion. CI #47 checked out the exact close-out merge and passed the original assertion and every workflow step. [M5 merge](https://github.com/thepembeweb/handovr/pull/8) · [M5 close-out](https://github.com/thepembeweb/handovr/pull/9) · [Final baseline logs](https://github.com/thepembeweb/handovr/actions/runs/48319201419/job/148356774723)

CI #47 passed frozen install, formatting, lint, type checking, build, 560 tests with zero skips, including 164 disposable PostgreSQL integrations, and four Chromium scenarios. The historical discovery and artifact evaluations and both Vercel package smoke paths passed. These checks exercise disposable PostgreSQL 17 and scripted models. [M5 coverage](M5-handovr-studio.md)

## Provider preflight

| Provider | Observed on 2026-12-09 SAST                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel   | Historical Preview `dpl_HVfLF8REaro3eCgR58P4J2ELLfvX` was ready in `iad1`. The retained health route returned HTTP 200. It deploys historical source `fcd9d4c8690bd48544554fcf4b62c5ec3e3b8e97`. Vercel confirmed the team is on Pro, and the project uses Node 22 with an iad1 default region. The isolated M6 Preview and its route protection passed the checks below.                                                    |
| Neon     | The separate Free project `handovr-m6-staging` uses PostgreSQL 17.12 in AWS us-east-1. Migrations 001–007 were applied and replayed on the `staging` branch and `handovr` database. Both direct and pooled connections verified TLS and read the full ledger. The pooled runtime login and separate direct migration login were verified against the staging ledger. The retained M1 branch was outside the migration scope. |
| Twilio   | The assigned number still uses POST inbound and status callbacks at the M1 origin. The balance was USD 19.648. Current usage for 8–9 December UTC showed nine inbound toll-free calls, 16 minutes and USD 0.352 posted. The Relay category returned zero. M1's exact Relay charge and credit allocation exception still applies.                                                                                             |
| OpenAI   | The operator config selects `gpt-4.1-mini-2025-04-14` and its metadata was accessible. The operator key received HTTP 403 from the organization costs endpoint. The owner checked the Usage dashboard at 14:40 UTC on 2026-12-09 and reported USD 0.001 for the Handovr-only key since 2026-12-08 at 00:00 UTC. This leaves USD 0.249 under the OpenAI acceptance ceiling at that timestamp.                                 |

Preflight added no calls, model invocations, provider deployments, migrations or routing changes. Paid tests require current usage evidence and a bounded estimate. Deployed acceptance requires an isolated preview, verified database and an authorized call setup.

## Staging migration evidence

On 2026-12-09 SAST the repository migration runner at `5c4838d085242e956a65d7e59f2c8a34c3fc5148` applied migrations 001–007 to the initially empty staging database. The apply took 5.2 s and replay took 1.5 s. Both verified TLS connections recorded ledger `[1, 2, 3, 4, 5, 6, 7]`. Independent read-only catalog checks passed for every migration and confirmed zero project and interview rows. The pooled URL now authenticates as `handovr_m6_runtime` and the direct URL retains the migration operator.
Runtime verification checked effective permissions across 32 relations and 249 columns. Rolled-back pooled probes exercised Studio login limits, project setup, voice writes, row locks, and generation-job access. The role was denied application and temporary table DDL, migration-ledger writes, Studio credential writes, and persisted transcript text edits. A fresh connection using the saved file confirmed both identities and the complete migration ledger with verified TLS. The synthetic probes left zero project, interview, or login-limit rows.

## Staging Preview deployment

The [protected M6 Preview](https://handovr-m6-staging-preview.vercel.app) is READY in `iad1` as `dpl_HXWxptkUdzxU1pCETzZpNcAoUSy5`. Vercel reported the effective Preview environment and Git branch `m6-integrated-qa-submission` at `5c4838d085242e956a65d7e59f2c8a34c3fc5148`. The Node.js 22 package allows up to 300 seconds for the voice stream and 120 seconds for artifact dispatch. Local HTTP and signed WebSocket smoke passed. The scanned package contained zero local credentials across its 28 files.

The owner-authorized initialization `dpl_AFZnEem6JoBKiHKAjM2x8m2zZ6UV` failed as designed, contained no credentials and received no domain assignment. Vercel showed no Production traffic target. The Git-linked project skips all automatic builds using its ignored-build command `exit 0`. A secret-free deployment established the effective Preview environment before runtime credentials were stored. The first prebuilt app attempt lacked branch-specific settings because the Vercel CLI could not read the GitHub remote from a linked worktree. A clean clone of the same commit supplied that Git metadata. All 21 environment settings were verified on the intended Preview branch, including seven sensitive server values. The direct migration credential stayed local. [Vercel first deployment](https://vercel.com/docs/deployments/environments#first-deployment) · [Branch-scoped environments](https://vercel.com/docs/environment-variables/manage-across-environments)

| Check                        | Observed                                                                                                                                                                                                       |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel Deployment Protection | Anonymous `GET /health` redirected to Vercel sign-in with HTTP 302.                                                                                                                                            |
| App startup                  | Authenticated `GET /health` and `GET /api/v1/info` returned HTTP 200. The API reported the pooled database, Twilio and OpenAI integrations configured. The durable startup reads the staging migration ledger. |
| Studio session enforcement   | `GET /api/auth/session`, `GET /api/projects` and `GET /api/dashboard` returned HTTP 401 with `no-store` through the authenticated Vercel boundary and without a Studio cookie.                                 |
| Worker protection            | `GET /api/internal/voice-dispatch` and `POST /api/internal/artifact-dispatch` returned HTTP 401 without a bearer. Artifact dispatch rejected GET with HTTP 405. All three responses used `no-store`.           |
| Twilio webhook               | `POST /api/voice/status` rejected an unsigned synthetic callback with HTTP 403. A read-only Twilio check confirmed the retained M1 inbound and status URLs still both use POST.                                |
| Staging database state       | Ledger 001–007 remained present with zero projects, interviews, legacy jobs and generation jobs.                                                                                                               |

Verification placed zero calls and made zero model invocations. The subsequent provider-style probes and staging ingress verification are recorded below.

## Non-chargeable staging QA

Verified the protected M6 Preview at `5c4838d085242e956a65d7e59f2c8a34c3fc5148` on 2026-12-09 SAST. The direct staging operator provisioned two synthetic managers with explicit certificate and hostname verification. The app continued to use its pooled runtime login. The test accounts and synthetic supplier onboarding fixture are confined to M6 staging.

| Area                   | Observed                                                                                                                                                                                                                                                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Studio sign-in         | Both managers signed in and received Secure, HttpOnly, SameSite=Strict cookies. Wrong credentials returned HTTP 401. Wrong Origin and missing CSRF returned HTTP 403. Logout revoked both sessions.                                                                                                                                          |
| Project and invitation | One project, one participant and one 30-second interview were created through deployed Studio. Project creation replay returned the same project. Studio issued and replaced a 15-minute invitation, and a stale revision returned HTTP 409. The code was displayed only at issuance and was absent after reload and from the read-back API. |
| Independent scope      | The second manager saw empty project and interview lists. Direct project, interview, transcript, artifact and trace requests returned HTTP 404, as did attempted invitation issuance for the owner's interview.                                                                                                                              |
| Chromium               | The owner signed in, opened and reloaded the interview deep link, replaced the invitation, and verified the mobile view at 390 px without horizontal overflow. An independent browser context was denied the interview. Both browser sessions were signed out.                                                                               |
| Signed HTTP            | Through the existing Vercel automation access, the signed synthetic status callback for an unknown call returned HTTP 204 and its unsigned counterpart returned HTTP 403. The signed callback with only provider headers redirected to Vercel sign-in with HTTP 302.                                                                         |
| Signed WebSocket       | Through the existing Vercel automation access, the signed handshake upgraded. The app closed an invalid unbound frame with code 1008, and an unsigned handshake returned HTTP 403. The signed provider-style handshake with only the Twilio signature redirected to Vercel sign-in with HTTP 302.                                            |
| Artifact dispatch      | Missing bearer returned HTTP 401. With the valid bearer, a deliberately invalid request returned HTTP 400 before job execution. Staging held zero calls, turns, generation jobs and active Studio sessions after the checks.                                                                                                                 |

At this stage Vercel sign-in blocked provider delivery before Handovr could validate the Twilio signature. The checks identified the need for separate staging ingress for signed voice traffic while Studio retained Vercel sign-in. Both Twilio POST callbacks pointed to M1. The checks placed zero calls and made zero model requests. [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection) · [Twilio Conversation Relay authentication](https://www.twilio.com/docs/voice/conversationrelay/onboarding)

A read-only Twilio check at 16:29 UTC reconfirmed USD 19.648 balance and USD 0.352 posted since 2026-12-08 at 00:00 UTC, covering nine inbound toll-free calls and 16 billed minutes. The returned usage contained no separate Relay line item. The latest owner-reported Handovr-only OpenAI total remains USD 0.001 at 14:40 UTC. Live calls and model runs require separate authorization.

## Staging-only Twilio ingress

The owner approved a dedicated public voice hostname while requiring Studio and worker protection. The voice-only Preview `dpl_5zzQt7SsTyEwF9aSGLhwAxNJNgmQ` in `iad1` runs the six voice functions from the exact M6 source `5c4838d085242e956a65d7e59f2c8a34c3fc5148`. A per-alias Vercel exception applies to `handovr-m6-voice-preview.vercel.app` alone. The protected Studio alias still resolves to `dpl_HXWxptkUdzxU1pCETzZpNcAoUSy5`. The voice package excludes Studio assets, Studio API entry points, and both dispatch entry points. It uses its own canonical callback origin and disables Studio in that deployment.

| Probe without Vercel credentials on the voice alias                               | Observed                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Synthetic signed POST to `/api/voice/status`                                      | HTTP 204. Missing and invalid signatures both returned HTTP 403.                                                                                                                                                                |
| Signed requests to admission, consent and end with an unknown call and no binding | HTTP 200 TwiML with hangup and no Relay connection. The wrong-number inbound request returned HTTP 403.                                                                                                                         |
| Signed Conversation Relay WebSocket                                               | The handshake upgraded. A syntactically valid setup with an unknown call and binding closed with code 1008. Missing and invalid signatures both returned HTTP 403 before upgrade.                                               |
| Unrelated paths and methods                                                       | All 18 tested combinations returned HTTP 404, including Studio routes and assets, both dispatch routes, and unauthorized methods on known voice routes.                                                                         |
| Protected aliases                                                                 | The generated voice URL and the Studio alias continued to redirect anonymous requests to Vercel sign-in. With Vercel test access and no Handovr credentials, the Studio session API and both dispatch routes returned HTTP 401. |

These checks used synthetic HTTP and WebSocket requests and placed zero calls and made zero model requests. The retained M1 POST callback destinations were reverified after the change. Signed provider-style ingress is ready for a separately authorized call. [Ingress configuration and rollback](../runbooks/m6-deployment.md#staging-only-twilio-ingress)

## First controlled live run

The M6 voice alias now uses the budget-capped voice-only Preview `dpl_7PcXsQx7rkJh4UJwJ1GdaLBUNhBW` from the same Git commit. The first live attempt aborted after one 72-second inbound call and zero Relay sessions. Both original M1 callbacks were restored at 18:50:33 SAST. Twilio later posted a USD 0.044 increase with one additional inbound call and two billed toll-free minutes. A separate signed synthetic rehearsal verified the correct 12-digit invitation path and consent refusal. The run used zero OpenAI discovery requests and zero artifact attempts. [Controlled run evidence](M6-live-voice-acceptance.md#controlled-run-1-outcome)

## Second controlled live run

Two inbound calls completed after 53 and 39 seconds without overlap. Staging recorded six rejected admission attempts and no bound interview or Relay session. Both original M1 callbacks were restored and verified at 19:21:00 SAST. No latency sample, OpenAI discovery request or artifact-generation attempt resulted. Reserve USD 0.044 for the second run until Twilio posts the charges. [Second run evidence](M6-live-voice-acceptance.md#controlled-run-2-outcome)

## Third controlled live run

Both callers used fresh Studio invitations, consented and entered Relay in their own staging interviews with zero rejected admissions or scope mismatches. The two inbound calls lasted 68 and 80 seconds. Relay sessions were sequential. Both original M1 callbacks were restored and verified at 20:18:17.505 SAST, 194 seconds after cutover. Caller-perceived latency and silence closure remain unverified.

After restoration, one protected dispatch validated and committed all six fallback artifacts for caller A. The run produced no structured claims or evidence links, so the worker made zero model invocations. The one discovery request timed out with no usage receipt. Live claim-linked synthesis and the remaining Studio journey are pending. [Third run evidence](M6-live-voice-acceptance.md#controlled-run-3-outcome)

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
