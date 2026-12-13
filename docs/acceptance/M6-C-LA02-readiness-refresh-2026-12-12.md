# M6-C-LA02 readiness refresh

**13 December 2026, SAST · Owner approvals recorded. Both executions pending.** The owner approved the scoped telephony exercise under Approval A and one synthetic discovery pilot request under Approval B. The outstanding prerequisites and live acceptance evidence are deferred until after release. The observations below capture the December 12 readiness refresh and the subsequent approval evidence. [Owner authorization packet](M6-C-LA02-owner-authorization-packet.md)

## Accepted source and deployed packages

At the December 12 refresh, PR #39 had merged head `497f3a7ecf2fc4b3020c358b1a1399ac98d7d71f` as `353e08d6ad6145bae65778f5a2fd705284b42c6a`. A fresh fetch and GitHub comparison both put `origin/main` at that merge, with no intervening commits. GitHub reports that push run `49000508154` completed successfully for the merge SHA. The dedicated worktree started clean at that SHA. [PR #39](https://github.com/thepembeweb/handovr/pull/39) · [Post-merge CI](https://github.com/thepembeweb/handovr/actions/runs/49000508154)

Both exact retained deployments resolved as Ready CLI Previews in the intended Vercel team’s isolated M6 staging project. Their common tracked source is `f35364ac9528ef3f9bae108d68acda421ace0d92`, tree `81e955bbf3394201e2bc35e83e3d57630dce8bcb`. Git verified that the source commit is an ancestor of accepted main. A complete tracked diff found 83 changed paths, including voice lifecycle and state handling, the discovery adapter and Responses transport, profile contracts and Vercel packaging. The previously documented acceptance-only difference applied to an older baseline. Candidate provenance is blocked for this run. [Accepted package builder](../../apps/api/scripts/build-vercel.mjs) · [Prior candidate evidence](M6-C-LA02-controlled-live-voice-acceptance.md#accepted-source-and-candidates)

| Candidate  | Restricted identity             | Deployed file and route inventory                                                                                                                                                                                                                               |
| ---------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Studio     | LA02-OPS-1212, Studio candidate | 39 files returned, including 11 function configs and five static files. Six voice functions plus health, API info, Studio API, voice dispatch and artifact dispatch. Manifest has the Studio API rewrite, filesystem handling, SPA fallback and Studio headers. |
| Voice only | LA02-OPS-1212, Voice candidate  | 19 files returned, including six function configs and zero static files. Exact allowlist below, followed by an unconditional 404. No Studio, static or dispatch route or function in the deployed manifest.                                                     |

The deployed file listings were complete. All 17 function configurations use `nodejs22.x`, `index.mjs` and `iad1`. Voice HTTP functions declare 15 seconds, Relay stream 300 seconds and the Studio artifact dispatch function 120 seconds. Both complete route manifests and the runtime, handler, region and duration of every function matched packages rebuilt locally from accepted main. The voice package uses a shared application entry point. The deployment inventory establishes the absence of a dispatch route and dispatch function. [Package builder](../../apps/api/scripts/build-vercel.mjs)

| Method           | Voice-only path        |
| ---------------- | ---------------------- |
| POST             | `/api/voice/inbound`   |
| POST             | `/api/voice/admission` |
| POST             | `/api/voice/consent`   |
| POST             | `/api/voice/status`    |
| POST             | `/api/voice/end`       |
| GET with upgrade | `/api/voice/stream`    |

At 20:43 SAST, anonymous HEAD returned Vercel Authentication redirects for both generated candidate URLs and the Studio alias. The Studio and dedicated voice aliases both resolved to their saved original targets. Only the voice alias had hostname-scoped bypass metadata. Anonymous HEAD on its root returned 404 on the original target. The retained candidate’s catch-all 404 was verified in its deployed manifest. A protected data-plane check of that candidate’s 404 is outstanding.

The deployment interface did not yield effective values. The packaged guard expects Studio disabled, durable discovery, five requests per call and 160 seconds. The candidate’s actual database attachment, model and profile, signed canonical HTTPS and WSS origins, silence interval and cap require deploy-specific readback. Alias and callback configuration can be compared without writes. A current successful signed request and its generated callback origins remain unverified. Fixture-based local signature and lifecycle tests carry no current hosted acceptance weight. [Deployment procedure](../runbooks/m6-deployment.md) · [Signed ingress and lifecycle tests](../../apps/api/tests/voice-postgres.integration.test.ts)

## Staging database

Neon metadata verified the isolated M6 staging project, the primary branch `staging`, the `handovr` database, PostgreSQL major version 17 and its idle 0.25 CU compute in AWS `us-east-1`. The endpoint reports transaction pooler mode with `pooler_enabled=false`. The saved runtime URL matches the pooled hostname for the compute with certificate verification, and the saved direct URL matches the compute hostname with TLS required. Neither URL was used to open a new connection. The actual candidate connection path and pooling are unverified. The operator configuration and Neon role inventory contain the runtime and operator roles. No existing read-only SQL credential was verified. Hosted SQL was skipped.

| Required SQL observation                                                  | State                                                                                                                                           |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration ledger and server version                                       | Current ledger and patch version unverified. Prior evidence recorded 001–007.                                                                   |
| Active interviews, call associations and Relay bindings                   | Counts unavailable. Twilio’s zero active call count only describes Twilio.                                                                      |
| Unfinished model invocations and pending generation jobs                  | Counts unavailable. Capture pending and running jobs distinctly.                                                                                |
| Synthetic fixtures, owner and manager identities, consent and invitations | Current counts and statuses unavailable. Preserve existing rows. The prior follow-up retained its synthetic fixture with an expired invitation. |
| Candidate database attachment and connection path                         | Unverified for both retained candidates.                                                                                                        |

Before execution, use an existing authorized read-only credential for a bounded SQL snapshot on the verified branch. Collect counts and dispositions, avoiding credentials, invitation values, user names and full identifiers in the report. Stop if active work exists or any required scope or state is uncertain. [Migrations](../runbooks/m3-migrations.md) · [Prior fixture disposition](M6-C-LA01-R01-remaining-studio-admission-consent.md#approved-expiry-only-follow-up) · [Durable scope tests](../../apps/api/tests/m3-postgres.integration.test.ts)

## Telephony and financial preflight

At the December 12 preflight, Twilio’s active primary Full account and assigned toll-free number matched the saved operator record. Independent inbound and status readbacks each matched the original HTTPS POST URL and method. The two paths share the saved original canonical HTTPS origin. The primary account listing returned zero subaccounts. Separate queued, ringing and in-progress reads returned zero calls. The assigned-number Pricing API and regional pricing both returned USD 0.022 per inbound toll-free minute. Twilio publishes USD 0.070 per Conversation Relay minute. [Twilio US Voice pricing](https://www.twilio.com/en-us/voice/pricing/us) · [Twilio Usage Records](https://www.twilio.com/docs/usage/api/usage-record)

| Twilio item                                                                                         |   USD |
| --------------------------------------------------------------------------------------------------- | ----: |
| Existing cumulative ceiling                                                                         | 2.000 |
| Posted for the account excluding subaccounts, December 8 00:00 UTC through December 12 18:41:24 UTC | 0.594 |
| Protected historical Relay and earlier-call reserves                                                | 0.464 |
| Two-attempt exposure, `2 × (4 × 0.022 + 3 × 0.070)`                                                 | 0.596 |
| Remaining after posted charges, existing holds and proposed exposure                                | 0.346 |

Usage Records showed 27 billed toll-free minutes and a zero posted Relay line. All 16 itemized assigned-number inbound calls had USD prices that reconcile to the inbound Usage Records total. Preserve USD 0.420 for historical Relay and USD 0.044 for earlier calls. Relay settlement and credit attribution retain the existing limited M1-LA-003 exception.

The archived OpenAI Cost export covers December 1 through December 12 UTC, with an exclusive end of December 13 00:00 UTC. Its local file timestamp is 11:06:40 UTC on December 12. The project and organization match the previously verified owner-confirmed Default project export, and all 15 monetary rows are scoped USD line items. Exact decimal aggregation gives USD 0.004476235 visible. The latest monetary bucket ended December 11 00:00 UTC. Posting cutoff is unavailable and pending commitments, including attributable A1 spend, are unresolved. [Prior scope verification](M6-G-LA01-owner-authorization-checkpoint.md#fresh-read-only-cost-evidence)

| OpenAI item                                                         |         USD |
| ------------------------------------------------------------------- | ----------: |
| Existing cumulative ceiling                                         | 0.250000000 |
| Visible expenditure in the scoped export                            | 0.004476235 |
| Protected historical and A1 reserves                                | 0.057000000 |
| Conditional discovery planning estimate at published Standard rates | 0.131200000 |
| Provisional remainder before other unverified commitments           | 0.057323765 |

The historical full-exercise estimate uses ten requests with a planning allowance of 24,000 uncached input tokens and an enforced 2,200 output tokens each, at USD 0.40 and USD 1.60 per million respectively. The observed Standard project default is historical evidence. The separately approved one-request pilot has its own post-release financial preflight. [Historical request budget basis](M6-C-LA02-controlled-live-voice-acceptance.md#financial-preflight-and-reconciliation) · [Pilot financial preflight](M6-C-LA02-owner-authorization-packet.md#approval-b--synthetic-discovery-pilot)

## Model eligibility

A read-only catalog request with the existing Handovr operator credential returned HTTP 200 for `gpt-4.1-mini-2025-04-14`. Accepted source identifies the legacy discovery profile `openai-4.1-mini-discovery-v1` with `business-process-analysis-v3`, strict structured output, nonstreaming discovery, a 6.5-second deadline and 2,200 maximum output tokens. Candidate runtime selection and billed tier remain unverified. OpenAI schedules the snapshot to shut down January 14, 2027. The release requires support through February 17, 2027. Model eligibility is blocked. [Model lifecycle](https://developers.openai.com/api/docs/deprecations) · [Profile registry](../../packages/contracts/src/openai-profiles.ts) · [Release freeze](../runbooks/m6-release-freeze.md)

The Luna profile is evaluation-only. Its historical discovery completions exceeded the 6.5-second deadline and lack adjudicated quality. Live-voice model selection and qualification are deferred until after release. An alternative needs verified scope, lifecycle, tier, pricing, strict-request compatibility, token bounds and applicable independent quality and latency evidence before model selection. Under Approval B, the owner approved one evaluation-only `gpt-5.4-mini-2026-03-17` request for synthetic supplier `complete-process`, turn 1. The count-only receipt verifies 1,218 input tokens against the 4,250 cap on main `1aef6f827b971079a69120a072b24e4df186ad5f`. The receipt binds the exact request digest, count projection digest and reviewed OpenAI billing scope. Paid execution is pending the fresh financial preflight and a discovery-only execution path with a durable one-shot claim. [Quality and lifecycle evidence](M6-D-real-model-quality-and-release-readiness.md#workload-profiles-and-selection-decisions) · [Pilot approval and receipt](M6-C-LA02-owner-authorization-packet.md#approval-b--synthetic-discovery-pilot)

## Staffing and consent

Caller A covers synthetic supplier onboarding. Caller B covers synthetic incident escalation. Both callers, the independent observer, primary operator, rollback operator and escalation contact are pending. Verify availability, devices and the observer’s ability to time responses without audio recording. Fix the window open and absolute close in UTC and SAST. Before any approved invitation, explain the synthetic purpose, admission, explicit consent, silence, normal closure, privacy, no audio retention, maximum duration and the ability to stop. After post-release preflight, in the separately authorized live execution assignment, the operator sets up two distinct synthetic projects, participants and interviews in protected Studio and delivers one invitation per caller privately.

## Proposed live test sequence

The two-caller plan is deferred until after release. It requires its own paid-discovery authorization covering the qualified live profile and request budget before execution.

1. Refresh provider and durable preflight, validate the exact approved targets and limits, and read back the rollback snapshot. Under Approval A, remove the existing exception for the dedicated voice hostname and confirm Vercel Authentication applies. Reassign only that alias to the exact approved candidate while protection is active. With authorized access, verify the signed HTTPS and WSS ingress and canonical origins, the route allowlist and the default 404. Reapply the exception for that hostname alone and repeat the ingress checks without Vercel test access. Confirm the Studio alias and both retained candidate URLs remain protected. Then assign the two exact approved Twilio HTTPS POST callbacks and read each one back independently.
2. On the observer’s common cue, each caller dials once. Confirm separate admission, consent, projects and interviews. Hold the first caller until both Relay sessions are active. While they overlap, each caller supplies distinct eligible evidence and receives a meaningful scoped reply. Pair provider Relay activation and end timestamps with durable SQL bindings using restricted identifiers. Require positive overlap, computed as earlier Relay end minus later Relay start, and independently check turns, evidence, proposals and discovery for cross-scope access. Carrier overlap alone cannot close M1-LA-001.
3. For M1-LA-002, record monotonic speech-end and first meaningful audible response times without audio. Record redacted caller, session and turn, first or subsequent response, both timestamps, elapsed duration, inclusion or exclusion reason and matched backend telemetry. Retain each complete slow sample and record interrupted, missed and acknowledgement-only turns separately. Target up to five usable turns per caller within the ten-request and duration caps. Record count, minimum, maximum, median, nearest-rank P95 at `ceil(0.95 × n)` and counts strictly above two and four seconds. Targets are median ≤2 s and P95 ≤4 s. At ten samples, P95 is the maximum. Label backend telemetry as a proxy. Report any shortfall in usable samples.
4. For M1-LA-004, B must have supplied eligible evidence, heard a meaningful response and overlapped with A. Start with at least 60 seconds before the verified session cap. Record B’s last eligible speech and keep B connected and silent for the approved 45 seconds. Require provider termination with Relay handoff reason `silence`, an accepted signed terminal callback and durable status and termination reason both `completed`. Correlate timestamps and verify zero discovery or model activity after closure. A explicitly asks to end and follows the normal closure path. Verify A’s signed callback and durable result independently. Preserve eligible evidence and any eligible queued job without dispatch.
5. Start rollback immediately on both attempts reaching terminal state, any abort, or the latest safe time before the absolute close. Complete restoration and verify it before optional evidence collection. Record scoped receipts and unresolved commitments afterward.

## Limits and stop conditions

| Control             | Proposed limit                                                                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Telephony           | Two attempts total, one per caller, zero redials, four billed inbound minutes and three billed Relay minutes per caller.     |
| Session and silence | 160 seconds per application session, 45 seconds silence for B, 60 seconds of cap headroom before starting B’s silence.       |
| Live discovery plan | Ten requests total, five per caller, 24,000 uncached input tokens per request for planning, 2,200 output tokens per request. |
| Financial estimates | Twilio USD 0.596. Historical full-exercise OpenAI estimate USD 0.13120000. Existing protected reserves stay held.            |
| Other               | Zero retries, fallback models, alternate prompts, extra calls, audio retention or dispatches.                                |

Stop immediately for missing approval or staffing, failed admission or consent, wrong target or callback, failed signed ingress, scope mismatch or leakage, wrong or unverified model or tier, insufficient headroom, reached limit, uncertain provider disposition, missing usage receipt, unexpected call, invocation or dispatch, failed terminal callback or invalid durable state. Treat failed restoration or readback as a release-blocking incident.

## Rollback record and readback

LA02-OPS-1212 is sealed in the ignored, ACL-verified operator records directory. It contains the exact original voice and Studio alias targets, voice hostname exception, Twilio callback pairs, retained candidate identities, proposed temporary target and restoration operations. SHA-256 `2f2e81587a363358c58e0f4f16b339dd00640310ee0dbd5b697d89c0883d0e8f`. The matching scoped Cost archive has SHA-256 `4f20884880ce7c7b35b278dc68f4572a4697fab2c52829b0f60657c9f9b32adb`. The rollback operator, escalation contact, absolute window close and owner approval of the 60-second target are pending. The record is a prepared snapshot. Final readback and staffing are required before use.

1. Freeze attempts and safely end any remaining authorized calls. Record the trigger time.
2. Restore both saved Twilio HTTPS POST callbacks on the exact assigned number. Read the number configuration back and compare inbound URL and method, then status URL and method independently.
3. Remove the temporary single-host exception, restore the saved original voice alias target and verify its deployment ID. Restore the saved exception for that hostname alone. Independently verify the Studio alias target, protection and both generated URL protection states.
4. Verify zero active calls, active Relay bindings and unfinished model invocations, and confirm there was no unexpected generation dispatch. Read provider and durable state. Capture costs, retain unresolved receipts and reserves, and record restoration UTC and outcome. Escalate immediately on any failed readback. [Handovr deployment rollback](../runbooks/m6-deployment.md#rollback) · [Vercel alias operation](https://vercel.com/docs/cli/alias) · [Twilio number configuration](https://www.twilio.com/docs/phone-numbers/api/incomingphonenumber-resource)

## Readiness classification

| Requirement                           | Status                | Evidence or outstanding gate                                                                                                                     |
| ------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| December 12 baseline and CI           | Verified              | Exact PR #39 merge and successful push CI.                                                                                                       |
| Pilot source and CI                   | Verified              | Exact PR #41 squash SHA and successful push CI. [CI run](https://github.com/thepembeweb/handovr/actions/runs/49104964971)                        |
| Voice candidate provenance            | Blocked               | Ancestor and full package inventory verified. Material source differences from accepted main.                                                    |
| Studio candidate protection           | Verified              | Anonymous authentication on generated URL and Studio alias.                                                                                      |
| Effective voice environment           | Unverified            | Effective values, signed origin, deployment database attachment and billed tier require readback.                                                |
| Staging database identity             | Verified              | Isolated project, branch and database verified through Neon metadata. Attachment is unverified.                                                  |
| Database cleanliness                  | Blocked               | Read-only SQL credential and current counts unavailable.                                                                                         |
| Twilio original callbacks             | Verified              | Both HTTPS POST pairs matched the saved configuration.                                                                                           |
| Dedicated voice alias                 | Verified              | Original target and hostname exception observed.                                                                                                 |
| Rollback record                       | Prepared              | Restricted snapshot sealed. Final readback, operator, contact and deadline pending.                                                              |
| Rollback operator                     | Pending               | Owner assignment and availability.                                                                                                               |
| Caller A                              | Pending               | Named participant, device, availability and disclosure.                                                                                          |
| Caller B                              | Pending               | Named participant, device, availability and disclosure.                                                                                          |
| Independent observer                  | Pending               | Named, available and equipped to time without recording.                                                                                         |
| Legacy live model eligibility         | Blocked               | Pinned snapshot retires before the required support horizon.                                                                                     |
| OpenAI financial readiness            | Blocked               | Visible scoped amount verified. Effective tier and pending commitments unresolved.                                                               |
| December 12 Twilio financial snapshot | Verified              | Posted USD 0.594, held USD 0.464 and estimated USD 0.596 fit within USD 2.000.                                                                   |
| Approval A                            | Approved              | Owner decision recorded 13 December 2026 for the scoped telephony and live Relay exercise.                                                       |
| Approval A execution                  | Pending               | After release, verify exact eligible package, effective values, signed ingress, staging SQL, Twilio preflight, staffing, window and restoration. |
| Approval B                            | Approved              | Owner decision recorded 13 December 2026 for one exact synthetic discovery pilot request.                                                        |
| Approval B execution                  | Pending               | After release, complete scoped financial reconciliation, review the one-shot execution path, and bind the operator and window.                   |
| M1-LA-001                             | Pending live evidence | Positive overlap and independent application scopes required.                                                                                    |
| M1-LA-002                             | Pending live evidence | Caller timing samples required.                                                                                                                  |
| M1-LA-004                             | Pending live evidence | Live silence and durable terminal trace required.                                                                                                |

M1-LA-003 retains its previously approved limited billing exception. M1-LA-005 remains accepted. [M1 acceptance](M1-LA-R01-final-live-acceptance.md) · [Owner authorization packet](M6-C-LA02-owner-authorization-packet.md)

## Local verification and activity totals

Node `v22.19.0` and pnpm `10.28.1` matched. Frozen offline dependency installation passed. Repository formatting, lint, typecheck, build and both local Vercel packages passed. The first Windows suite reported a discovery test timeout and a native ACL verification failure. Both test files passed when rerun with a single worker. The full-suite follow-up is recorded in the draft PR. The successful baseline Linux CI includes PostgreSQL integration coverage. No fresh hosted acceptance was performed.

| Activity                                           | Total |
| -------------------------------------------------- | ----: |
| Paid inference                                     |     0 |
| Twilio calls                                       |     0 |
| Relay sessions                                     |     0 |
| Invitations created                                |     0 |
| Hosted database writes                             |     0 |
| Manual alias changes                               |     0 |
| Callback changes                                   |     0 |
| Artifact dispatches                                |     0 |
| Serving provider deployments                       |     0 |
| Canceled automatic Vercel Git Previews             |     1 |
| Generated aliases attached to the canceled Preview |     1 |

Publishing the evidence branch on December 12 at 20:50 SAST caused Vercel to register a Git Preview for `e90b0f0853c3e28857405e6925646ec1f968c8e1` and attach a generated alias. Vercel reports the Preview as `CANCELED` with zero build events. The generated alias still points to that canceled record. Post-publication readbacks independently matched the saved dedicated voice and Studio alias targets. [Publication readback](https://github.com/thepembeweb/handovr/pull/40)
