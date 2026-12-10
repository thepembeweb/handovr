# Judging operations and funding

**Planning only.** Confirm free, usable sponsor, administrator, and judge access through 17 February 2027 at 03:00 SAST, with coverage starting no later than the earlier published judging start. Obtain a separate owner-approved judging budget and a named primary and backup operator. [Competition requirements](competition-requirements.md) · [Judge access runbook](../runbooks/m6-judge-access.md)

## Workload estimates

Estimate the envelope after choosing the exact deployment and tariffs. The table uses a planning example of a **160-second** call and **five** discovery requests per session, derived from the controlled package, plus one synthesis per successful session. It allows per-call rounding to three minutes for budgeting. These are scenarios, not forecasts or approved limits. The operator must substitute the actual verified call limit and request/retry caps. At the template's 240-second session limit, use up to four billed minutes per call before any account-specific rounding rules. Confirm the smaller of the configured interview and bounded runtime deadlines and leave shutdown headroom.

| Scenario                       | Sessions | Voice and Relay minutes, each | Discovery requests | Initial synthesis | Optional regeneration | Worker job equivalents before retries |
| ------------------------------ | -------: | ----------------------------: | -----------------: | ----------------: | --------------------: | ------------------------------------: |
| Independent rehearsal          |        2 |                             6 |                 10 |                 2 |                     1 |                                     3 |
| Judging planning case          |       10 |                            30 |                 50 |                10 |                     3 |                                    13 |
| Demand and retries contingency |       25 |                            75 |                125 |                25 |                    10 |                                    35 |

Budget for denied/admission-only calls, retries, separately billed voice/Relay legs and rounding, separate model invocation and artifact caps, and protective termination behavior. Price discovery and artifact workloads separately from approved model profiles, token bounds, accepted accounting classifications and provider tariffs. OpenAI cost is the sum across input, applicable cached input and output categories using published rates per million tokens, plus unresolved holds. Twilio cost is inbound billable minutes × region/number rate + Relay minutes × Relay rate + rental, tax and applicable charges. If approved, separately account for any route required to absorb judge-side call costs. The operator must confirm regional rates, number capabilities and whether judges incur carrier charges. [Twilio Voice pricing](https://www.twilio.com/en-us/voice/pricing)

Estimate Vercel HTTP, WebSocket connection duration, function compute/memory, scheduled dispatch, transfer and protection entitlements. Estimate Neon active/idle compute, connections, storage, restore/branch costs and egress. Include retries, cold starts, multiple concurrent sessions, migration verification and support reserve. The owner should approve a costed envelope with tariff observation dates, an alert threshold below the authorized cap, and the replenishment or recovery process. Exact pricing and plan decisions remain pending.

## Historical acceptance ledger

| Provider |        Ceiling | Last exact posted |  Held reserves | Provisional remaining |
| -------- | -------------: | ----------------: | -------------: | --------------------: |
| OpenAI   | USD 0.25000000 |    USD 0.00340805 | USD 0.05700000 |        USD 0.18959195 |
| Twilio   |      USD 2.000 |         USD 0.594 |      USD 0.464 |             USD 0.942 |

Keep all reserves held. Delayed Relay posting and attribution and the OpenAI A1 receipt remain open. The historical ceilings are separate from judging funding. Reconcile provider records through explicit cutoff timestamps and keep unresolved usage held under existing classifications. [Accepted accounting record](../acceptance/M6-C-LA01-R01-remaining-studio-admission-consent.md#consumption-and-financial-reconciliation) · [M6-D expenditure](../acceptance/M6-D-real-model-quality-and-release-readiness.md#future-expenditure-and-authorization)

## Run the approved window

- Before entry, check exact live deployment, signed admission, separate Studio and API protections, dedicated manager isolation, scratch/provisioning data rights, working invitation renewal, support contacts and free dial-in for supported caller regions.
- Set operator coverage and escalation. Review health, active sessions, successful artifact publication, delayed usage, and reconciliation daily during judging and after anomalies. Keep redacted notes and access failures, without raw invites, contact details or transcripts.
- Keep existing invite admission, bounds, authentication, authorization, abuse controls, data isolation and worker policies. Test any legitimate concurrent and regional judge paths before launch. A judge hitting a limit needs a quick assisted route.
- Before funding exhausts, escalate to the owner to fund recovery, restore the verified route or contact the organizer. Unexpected shutdown, denial or a paywall jeopardizes eligibility. Pause additional owner tests first. If safety or an authorized hard expense limit requires halting traffic, preserve scope and evidence, use the approved rollback path, notify the owner, and resolve judge availability with the organizer. Restore only under renewed authorization.
