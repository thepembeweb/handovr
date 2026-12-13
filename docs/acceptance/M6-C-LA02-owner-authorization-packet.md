# M6-C-LA02 owner authorization packet

**13 December 2026, SAST · Both owner decisions recorded in writing.** Outstanding prerequisites and live acceptance evidence are deferred until after release. Each execution is pending and requires its own preflight and execution assignment. [Readiness report](M6-C-LA02-readiness-refresh-2026-12-12.md)

## Approval A — Telephony and live Relay

**Owner decision — Approved. Execution — Pending.**

**Approved scope.** One temporary assignment of the dedicated voice alias to an eligible retained Voice candidate and one exception scoped to that hostname. The assigned number's inbound and status callbacks may be set to the candidate's canonical `/api/voice/inbound` and `/api/voice/status` paths, both HTTPS POST. Restricted record LA02-OPS-1212 identifies the observed retained candidate and the original and proposed targets. Its SHA-256 is `2f2e81587a363358c58e0f4f16b339dd00640310ee0dbd5b697d89c0883d0e8f`. The Voice candidate must expose the five approved POST routes and one WebSocket route with a default 404. The Studio alias and generated URLs must be protected.

The scope includes protected Studio setup for two distinct synthetic projects and interviews, private invitation delivery, two inbound attempts total, one per caller, zero redials, at most four billed toll-free minutes and three billed Relay minutes per caller, and a 160-second application session cap. Reserve USD 0.596 within the USD 2.000 ceiling and preserve the USD 0.464 historical hold.

**Before post-release execution.** Verify the exact eligible package and source parity, effective runtime, signed ingress, protection, read-only staging SQL state and refreshed Twilio preflight. Bind the exact deployment and routing references to sealed readbacks. Confirm two named callers, consent, an independent observer, a primary operator, a rollback operator, an escalation contact, the UTC and SAST execution window and the restoration deadline. The proposed 60-second restoration confirmation target still requires an explicit decision. Independently read back both saved callback pairs and the alias and exception restoration state. Start rollback on completion or any abort, with enough time to finish before the window closes. The two-caller exercise also requires paid-discovery authorization for its qualified live model and full request budget.

## Approval B — Synthetic discovery pilot

**Owner decision — Approved. Execution — Pending.**

**Approved scope.** One request for synthetic supplier `complete-process`, turn 1, on accepted main `1aef6f827b971079a69120a072b24e4df186ad5f`. Use the evaluation-only `openai-5.4-mini-discovery-v1` profile, pinned `gpt-5.4-mini-2026-03-17` snapshot and `business-process-analysis-v3` prompt. Keep strict nonstreaming structured output, reasoning `none`, 2,200 maximum output tokens, a 6.5-second deadline, zero tools, zero retries, zero fallback and zero synthesis. [Pilot runbook](../runbooks/m6-model-profile-evaluation.md) · [Accepted main CI](https://github.com/thepembeweb/handovr/actions/runs/49104964971)

**Verified input evidence.** Restricted count-only receipt `aca45e30-d706-47c2-8830-c818901e987b` binds the exact request and count projection to the reviewed billing organization and project. The provider counted 1,218 input tokens, 3,032 below the 4,250 cap.

- Exact request SHA-256 `75dd3b64addeb506ce17c174cf24472b974c96babd90b6d01f2d4dc1b683941a`
- Count projection SHA-256 `7e9401bfc9e85a4d35db2b005f240bcad5ed7c41fc65629ee99fd710342d51ec`
- Sealed receipt SHA-256 `477b8dd2299109ce1fb78154c971c5281736e9401299c2a6088d3dcf59dab0db`

**Before post-release execution.** Independently review the exact source, receipt and billing scope. Obtain a fresh scoped Cost export and reconcile posted spend, pending commitments and any exposure from the count request. Verify the Standard billing basis. At published Standard rates, the exact counted input and maximum output estimate USD 0.010813500. Preserve the USD 0.057 historical hold and durably reserve USD 0.016 before submission within the USD 0.250 cumulative ceiling. Posted spend, other pending commitments and any separately approved exposure reserve must total at most USD 0.177. If scoped evidence leaves an unresolved gap, obtain a separate written owner financial decision backed by independently reviewed coverage. [Model pricing](https://developers.openai.com/api/docs/models/gpt-5.4-mini)

Independently review a discovery-only execution path that enforces the exact request and 4,250-token cap and durably claims the single attempt before provider transport. The current runner requires both workloads' evidence and a combined USD 0.051 reserve. Bind the reviewed scope, financial reconciliation, named operator, independent reviewer and fixed window in the restricted execution record. Capture the eventual request ID, exact usage and returned service tier in restricted evidence. Hold the reservation through reconciliation if the outcome or billing is uncertain.
