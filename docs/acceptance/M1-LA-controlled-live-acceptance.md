# M1-LA — Controlled live acceptance

Acceptance preparation on 2026-12-08 (SAST). M1 live acceptance is blocked on provider approvals, credential setup and a controlled call window. This report records the observed local and GitHub results and the outstanding live gates.

## A. Candidate identity

| Item                                               | Verified value                                                                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Accepted implementation head                       | `6976a248793a08d00dd0956ec53940ff31656ddf`                                                                         |
| Accepted merge and effective branch baseline       | `cbb7900dc6fd4a67218ca1d7e12ed62fee203313`                                                                         |
| Source tested locally                              | `cbb7900dc6fd4a67218ca1d7e12ed62fee203313`, with the same Git tree as the accepted implementation head             |
| Acceptance branch                                  | `m1-la-controlled-live-acceptance`                                                                                 |
| Assigned checkout                                  | `C:\projects\handovr-m1`                                                                                           |
| Operator                                           | Acceptance engineering. Provider account operation and caller confirmation await the owner and authorized callers. |
| Live environment, deployment URL and deployment ID | Pending approved target and deployment                                                                             |

The fetched `origin/main` matched the accepted merge at verification. The merge's second parent is the accepted implementation head. GitHub reported successful runs for the accepted implementation and the `main` merge. [Merged source PR](https://github.com/thepembeweb/handovr/pull/2) · [Accepted source CI](https://github.com/thepembeweb/handovr/actions/runs/48115412021) · [Post-merge CI](https://github.com/thepembeweb/handovr/actions/runs/48122971125)

## B. Neon environment

**LA01 — Pending operator action.** The connected Neon Free organization returned no project matching `handovr`. The checkout's runtime and migration connection variables were unconfigured. The isolated target, PostgreSQL version, region, TLS, roles, migrations, schema, constraints and runtime transaction behavior all require live verification.

- Approve a dedicated development or acceptance target. If an isolated Handovr database already exists under another name or scope, identify it before creating one. The proposed database is `handovr` and the existing migrations own schema `handovr_m1`.
- Select the Neon region and the closest supported Vercel execution region together. Record both actual regions and measure runtime–database latency. Supply a pooled runtime connection and a separate direct operator connection with `sslmode=verify-full` through the approved secret store. Use a scoped runtime role and keep migration credentials in the operator environment. Neon uses PgBouncer transaction pooling. [Neon pooling](https://neon.com/docs/connect/connection-pooling) · [Neon runbook](../runbooks/m1-neon-setup.md)
- Confirm the database identity and pre-migration state. Run `pnpm --filter @handovr/api voice:operator migrate` over the direct connection. Verify `001` and `002`, run the migration again, and verify scoped runtime reads and writes, required constraints and commit/rollback behavior over the pooled connection.

The acceptance suite used a disposable PostgreSQL 17.12 instance on loopback for fresh migrations, upgrade from `001`, scoped persistence and concurrency. Those results cover local PostgreSQL. The Neon environment received no mutations.

## C. Vercel environment

**LA02 — Pending operator action; follows LA01.** The Vercel connector returned no Handovr match in the personal scope or the accessible team. A selected project, plan, Function configuration, deployment region, stable origin, protection settings and sensitive environment values remain outstanding. No Vercel artifact was uploaded.

- Vercel documents native Node.js WebSockets, support for Node.js 22, and `maxDuration` in the Build Output API. The local package requests 300 seconds for `/api/voice/stream` and 15 seconds for HTTP. The documented Fluid Compute maximum is 300 seconds on Hobby and 800 seconds on Pro and Enterprise in general availability. WebSocket connections close at the Function's maximum duration and new connections can reach a different instance. Idle behavior, effective duration and plan eligibility must be verified for the selected deployment. The application checks ping/pong and has its own silence limit. [WebSocket lifecycle](https://vercel.com/docs/functions/websockets) · [Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions) · [Function limits](https://vercel.com/docs/functions/limitations) · [Build Output API](https://vercel.com/docs/build-output-api/primitives#functions)
- Approve a dedicated public synthetic acceptance target and its HTTPS alias. Set `PUBLIC_BASE_URL` to the exact origin and configure sensitive runtime values using the Vercel environment settings. Use distinct invitation and dispatch secrets. Set `VOICE_RUNTIME_MAX_SECONDS` only after verifying the actual Function limit, at or below the packaged maximum. Keep signature and bearer authorization enabled. Preview and generated deployment URLs can be covered by Standard Protection. [Deployment protection](https://vercel.com/docs/deployment-protection) · [Deployment runbook](../runbooks/m1-vercel-deployment.md)
- After the prebuilt deployment, check `/`, `/health` and `/api/v1/info`, then verify Neon connectivity and deployed handling of unsigned HTTP, invalid signatures, unsigned WSS, and unauthorized dispatch. Verify the intended signed provider request can reach the stable origin before counting the connectivity gate. Local artifact smoke used fixture-signed requests with the packaged Node server.

## D. Twilio environment

**LA03 — Pending operator action; follows LA02.** The owner previously reported an existing toll-free number and a working South African dialing route. Twilio account access, ownership, voice capability, current balance, credit eligibility, geographic reach, onboarding terms and the existing webhook/fallback configuration remain unverified. No routing update, live signature verification, TwiML response or signed Relay setup was observed. The test produced no audio recordings. The account's recording configuration remains pending verification. [Conversation Relay onboarding](https://www.twilio.com/docs/voice/conversationrelay/onboarding)

After the owner authorizes the routing change and LA02 passes, securely capture the prior inbound webhook or TwiML App, methods, status callback and fallback configuration. Apply HTTPS `POST` routing for `/api/voice/inbound` and `/api/voice/status` on the approved origin. Use the application's signed TwiML and leave persistent call recording disabled.

Rollback restores the saved webhook or TwiML App, methods, status callback and fallback on the same number. Read the configuration back to confirm restoration. Agree with the owner whether to retain routing after the test. If the deployment fails, restore the saved routing before changing the alias where authorized. The previous configuration still needs to be captured in the Twilio console. [Twilio runbook](../runbooks/m1-twilio-configuration.md)

## E. OpenAI environment

**Pending operator action.** The candidate pins `gpt-4.1-mini-2025-04-14`, which appears in the published model documentation. The operator environment lacked a configured OpenAI key. No OpenAI project access, billing configuration, real API response or audible follow-up was verified. This run made zero live requests. Provider token counters, observed errors and timeout behavior are unavailable. [OpenAI model documentation](https://developers.openai.com/api/docs/models/gpt-4.1-mini)

## F. Live test results

| Test                              | Status  | Expected                                                                                                                                                                             | Observed                       | Evidence                                                                                                        |
| --------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| A — Happy path                    | Blocked | Signed admission and consent, Relay setup, audible model follow-up, durable completed turn and terminal outcome without duplicates                                                   | Call unexecuted                | Requires the validated deployment, a fresh synthetic invitation and one authorized caller                       |
| B — Invalid admission             | Blocked | Caller receives a rejection. Discovery session, model activity and discovery evidence are absent                                                                                     | Call unexecuted                | Requires a single invalid or expired synthetic invitation and correlated logs/SQL                               |
| C — Interruption and withdrawal   | Blocked | Barge-in suppresses stale output, current input can receive a response, DTMF withdrawal persists and discovery ends                                                                  | Call unexecuted                | Requires caller confirmation and a redacted event/SQL trace showing retained consent history and terminal state |
| D — Duration closure              | Blocked | A short requested duration closes before the Function limit and preserves eligible completed turns                                                                                   | Call unexecuted                | Requires a fresh short-duration invitation and closure timing, provider, and SQL evidence                       |
| E — Concurrent calls              | Blocked | Overlapping calls remain isolated across sessions, projects, consent, turns and responses                                                                                            | Calls unexecuted               | Requires two approved caller aliases, two invitations and distinct SQL assertions                               |
| F — Cross-invocation state        | Blocked | Signed HTTP and WSS invocations share durable authority and reject duplicate evidence                                                                                                | Correlation unexecuted         | Reuse test A and correlate redacted deployment traces with scoped SQL assertions                                |
| G — Bounded dispatch              | Blocked | Authenticated invocation while the browser is closed claims and completes one job. Repeat invocation cannot recomplete it. Unauthorized access is rejected, and cache controls apply | Deployed invocation unexecuted | Requires the acceptance database, one fixture job, bearer-protected deployment and completion timestamps        |
| H — Setup and disconnect evidence | Blocked | Early input obeys eligibility, first completed eligible turn persists, and ordinary hangup respects the drain boundary and stops new model work                                      | Call observation unexecuted    | Reuse an approved call and reconcile redacted setup, turn, terminal and drain events                            |

Use the synthetic supplier onboarding scenario and record aliases and redacted trace identifiers. Deliver one-use codes privately from the interactive operator console. The caller must confirm that the model follow-up was audible. [Controlled live runbook](../runbooks/m1-live-acceptance.md)

## G. Performance

| Measurement                                 | Observed                                                 |
| ------------------------------------------- | -------------------------------------------------------- |
| Caller speech end to first audible response | 0 samples. Median, P95 and observed maximum unavailable. |
| Transcript receipt to model request         | 0 live samples                                           |
| Model request to completed response         | 0 live samples                                           |
| Model response to first outbound text       | 0 live samples                                           |
| Cold and warm observations                  | Unmeasured across provider regions                       |

Time end-of-speech to the first audible response with a separate caller-side timer and no persistent audio recording. Record individual redacted values and distinguish cold and warm observations. Record the three backend intervals separately from caller timing. If P95 is reported, use the nearest-rank method and label the sample size and its limits. The targets of median ≤2 s and P95 ≤4 s remain unverified.

## H. Cost

| Item                                              | Observed or proposed                                                                                |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Approved budget                                   | Pending. Proposed first cycle ceilings are USD 2 for Twilio and USD 0.25 for OpenAI.                |
| Live calls, total duration and billable durations | 0 calls and 0 elapsed call seconds in this run. No Twilio voice or Relay billing records inspected. |
| Twilio charges and promotional credit             | Actual charges, credit consumption and remaining balance pending account verification.              |
| OpenAI requests, input and output tokens          | 0 live requests in this run. Provider token records and actual charges unavailable.                 |
| Neon and Vercel usage                             | Live metering unavailable. This run provisioned no remote resource.                                 |
| Caller-side telecommunications cost               | Unknown. Verify the test route with the caller.                                                     |

The published US list prices are USD 0.022 per inbound toll-free minute and USD 0.07 per Conversation Relay minute. Three billable minutes of each would list at USD 0.276 before billing increments, taxes or other fees. Verify the account's actual rate and available credit before the first call. GPT-4.1 mini lists at USD 0.40 per million uncached input tokens and USD 1.60 per million output tokens. Estimate model charges from measured tokens and reconcile them when billing is available. [Twilio Voice pricing](https://www.twilio.com/en-us/voice/pricing/us) · [OpenAI model pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini)

## I. Defects and limitations

- No provider-specific source defect or remediation commit was identified during this preparation. Provider traffic and shutdown behavior await live traces. M1-R02 documents commit uncertainty and hard-termination loss of in-memory receipts. This run made no live persistence attempt, so there are no live commits to reconcile. [M1-R02 limits](M1-R02-session-establishment-bounded-shutdown.md)
- Acquire Neon pooled/direct connections via an authorized secret store, configure the Vercel project and public origin, and coordinate Twilio onboarding, available credit, routing approval, caller consent and both spending caps. Confirm OpenAI project and billing access. Keep provider secrets, phone data and raw invite codes out of the evidence.
- After authorized live runs, reconcile uncertain activation, withdrawal or evidence drains against the signed callbacks and SQL. Disable disposable invitations and jobs as appropriate and preserve redacted evidence. A recurring dispatch schedule is unnecessary for test G.
- M2 owns adaptive discovery. M3 owns the full persistence and retention model and handling of durable ingress across hard termination. This acceptance branch changes documentation only.

## J. Final live gate assessment

| Gate group        | Passed or established                                                                                                                                                                                                            | Outstanding                                                                                                                                                                                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source foundation | Accepted merge, equal source trees, successful accepted-source CI and successful post-merge `main` CI. The full local validation suite reproduced 248 passing tests, including 54 PostgreSQL integration tests, with zero skips. | Independent review of this evidence package                                                                                                                                                                                                                            |
| Neon              | Read-only discovery via the connected Neon account                                                                                                                                                                               | Approved isolated target, region and TLS, migration versions `001` and `002`, schema and constraints, least-privilege runtime access, transactions and scoped persistence                                                                                              |
| Vercel            | Published platform support and local Node.js 22 packaging                                                                                                                                                                        | Approved project and environment, actual plan/Fluid Compute/region/duration, stable origin, frontend and API smoke, Neon readiness, security and protection, live signed WSS and effective session lifetime                                                            |
| Twilio and OpenAI | Published onboarding and model information                                                                                                                                                                                       | Current balance and configuration, rollback snapshot and approved routing, real signed HTTP/WSS, caller admission and consent, audible model follow-up, completed SME turn, withdrawal, duration, invalid admission, concurrent callers and cross-invocation authority |
| Operations        | This run created no provider resources, initiated no calls or model requests and produced no recordings. Validation and evidence contain no credentials.                                                                         | Deployed dispatch, measured latency, token/rate evidence and actual charges, live recording settings, provider cleanup and final exact-head PR CI via GitHub                                                                                                           |

### Deterministic verification

Frozen installation, formatting, lint, typecheck, tests, build, Vercel packaging and local packaged HTTP/signed WSS smoke passed with Node 22.19.0 and pnpm 10.28.1. All 248 tests passed, including 54 real PostgreSQL 17.12 integration tests, with zero skips. Twilio and OpenAI inputs used fixtures. The Vercel artifact ran locally. Diff and staged credential checks passed for this documentation change.

The exact-head PR run is tracked on GitHub. [Acceptance branch workflows](https://github.com/thepembeweb/handovr/actions?query=branch%3Am1-la-controlled-live-acceptance)

**Readiness: Blocked, with reasons.** LA01 and LA02 require approved targets and secure configuration. LA03 and LA04 additionally require active Twilio access, current credit verification, routing authorization, an OpenAI budget and two authorized callers. LA05 depends on actual provider runs and billing evidence. Independent source review preceded this package. Final live acceptance remains outstanding.
