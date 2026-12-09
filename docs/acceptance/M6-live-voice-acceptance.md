# M6 live voice acceptance

| Gate                                        | Result                   | Required evidence                                                                                                                              |
| ------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| M1-LA-001 concurrent active Relay sessions  | Pending                  | Two independently admitted and consented call sessions with overlapping active intervals, separately scoped transcripts and discovery records. |
| M1-LA-002 caller-perceived response latency | Pending, zero M6 samples | Speech-end to first audible response, per-turn results, median, nearest-rank P95 and interruptions.                                            |
| M1-LA-004 silence closure                   | Pending                  | Provider termination and durable silence closure, preserved eligible evidence and one terminal outcome without duplicate generation.           |

## First paid-run preflight

On 2026-12-09 at 16:38 UTC, a read-only Twilio check confirmed USD 19.648 balance, USD 0.352 posted since December 8 at 00:00 UTC, and zero separately posted Conversation Relay usage. Keep the earlier USD 0.420 unposted Relay reserve until the charges reconcile. The M1 number uses HTTPS POST on `/api/voice/inbound` and `/api/voice/status` at the retained M1 origin. Both destinations and methods were confirmed for restoration. OpenAI returned HTTP 200 for pinned model metadata and HTTP 403 for organization costs with the Handovr key. The last owner-provided USD 0.001 was checked at 14:40 UTC and must be refreshed for the planned window. [Twilio US rates](https://www.twilio.com/en-us/voice/pricing/us?v=7) · [OpenAI model rates](https://developers.openai.com/api/docs/models/gpt-4.1-mini?site_locale=en)

Prepared two independent 180-second Studio interviews on the exact M6 staging Preview. Caller A uses synthetic supplier onboarding and Caller B uses synthetic incident escalation. Each has a distinct project, participant and interview. Invitations will be issued privately at the approved window. Preparation placed zero calls and made zero model requests.

| Item           | Proposed bound                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routing window | Up to 10 minutes. Restore both M1 POST callbacks immediately after the two attempts or an abort and verify the restored destinations.                                                                                                                                                                                                                                                                                                                                                                                                        |
| Twilio         | Two inbound attempts with no retries. Allow up to four billed toll-free minutes and three Relay minutes per call. At USD 0.022 and USD 0.07 per minute, respectively, the estimated additional charge is USD 0.596. Reserve USD 0.60. With posted spend and the historical Relay reserve, the provisional total is USD 1.372 of the USD 2 ceiling.                                                                                                                                                                                           |
| OpenAI         | Before opening the window, verify a staging-only runtime cap of five discovery requests per call. Allow one artifact synthesis attempt. With no provider contact, the local adapter envelopes measured 18,000 discovery context bytes and 96,000 artifact context bytes plus prompts and schemas. Budgeting one input token per byte, 1,500 extra input tokens per request, and the full output caps yields about USD 0.1941 at the pinned model's list rates. Reserve USD 0.20 subject to a fresh dashboard total and the USD 0.25 ceiling. |
| Observer       | Record caller-side speech-end to first audible response, up to five measured turns per caller. Verify the active overlap, then leave one call silent for the configured 45 seconds and end the other normally. Record interruptions, missing samples and closure separately.                                                                                                                                                                                                                                                                 |

## Controlled run 1 outcome

On 2026-12-09 SAST, two callers and the observer were confirmed ready and the owner reported current Handovr-only OpenAI usage of USD 0.001. At 16:44 UTC Twilio showed USD 0.352 posted and no separately posted Relay usage. With the earlier USD 0.420 Relay reserve and the USD 0.60 run reserve, planned Twilio exposure was USD 1.372 against USD 2. With USD 0.020 reserved for the known canceled OpenAI request and USD 0.20 for the run, planned OpenAI exposure was USD 0.221 against USD 0.25.

The M6 voice alias used Preview `dpl_7PcXsQx7rkJh4UJwJ1GdaLBUNhBW` from commit `5c4838d085242e956a65d7e59f2c8a34c3fc5148` with a startup check for the five-request and 160-second session caps, the canonical voice origin, and disabled Studio on that deployment. The 160-second cap leaves room for the handshake and shutdown within the three-minute Relay limit. All 18 unrelated-path and method checks returned HTTP 404. Studio and worker endpoints remained protected.

| Time on 2026-12-09 SAST | Evidence                                                                                                                                                                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 18:48:40                | Verified both Twilio POST callbacks pointed to the M6 voice origin.                                                                                                                                                                                                                               |
| 18:50:33                | Aborted when one inbound call had arrived by the cutoff. Restored both original M1 HTTPS POST callbacks and verified them in under two minutes from cutover.                                                                                                                                      |
| 18:51:36                | Ended the identified test call `750f5efe8512` through Twilio after routing restoration and confirmed completion. Twilio recorded 72 seconds.                                                                                                                                                      |
| 18:52:07                | Independently verified both M1 routes and USD 0.352 cumulative posted. The call charge was still pending. At USD 0.022 per billed minute, 72 seconds rounded up to two minutes gives an estimated USD 0.044 reserve. Provisional cumulative Twilio exposure including both reserves is USD 0.816. |

Staging recorded one closed inbound call with four admission attempts and no bound interview. Both interviews remained in created state with consent pending. There were zero Relay sessions, eligible turns, paid discovery requests or artifact-generation attempts.

| Acceptance gate                    | Result                                                                 |
| ---------------------------------- | ---------------------------------------------------------------------- |
| M1-LA-001 concurrent Relay         | Pending. No Relay session activated.                                   |
| M1-LA-002 caller-perceived latency | Pending. Zero qualifying samples. Median and P95 are unavailable.      |
| M1-LA-004 silence closure          | Pending. The call ended before consent and Relay activation.           |
| Integrated artifact generation     | Pending. The abort left no eligible source evidence or generation job. |

## Admission rehearsal and billing reconciliation

On 2026-12-09 at 19:12 SAST, the guarded M6 voice Preview accepted an operator-signed synthetic inbound webhook and returned the 12-digit invitation prompt. It rejected an 11-digit entry, returned a new signed callback step, and left the disposable invitation usable. The correct 12-digit code then bound the synthetic call to its rehearsal interview, consumed the invitation and presented the consent disclosure. A refusal returned hangup TwiML and left the interview cancelled with `consent_declined`. Durable state recorded one failed attempt, zero Relay sessions, zero turns, zero model requests and zero generation jobs for the fixture.

The rehearsal created one synthetic inbound record through the deployed application and placed zero Twilio calls. It did not use the invitations or interview scopes from the paid attempt. The two retained M1 callback destinations and methods were verified again. The rehearsal confirms the current admission and refusal path. A later read-only check of Twilio Call Events for the first paid run found an 11-digit submission, a 12-digit submission that matched neither issued invitation, and two empty submissions. No invitation digits were retained in the report.

At 19:11 SAST, Twilio's cumulative posted total increased from USD 0.352 to USD 0.396, with one additional inbound call and two additional billed toll-free minutes. That reconciles the USD 0.044 increase to the completed 72-second test call. The per-call price field was still empty. The available balance was USD 19.604 and no separate Relay usage was posted. Retain the USD 0.420 historical Relay reserve, for USD 0.816 in provisional cumulative Twilio exposure. There were zero additional OpenAI requests in rehearsal. A fresh Handovr-only usage total and readiness confirmation are required before requesting another paid window.

## Controlled run 2 outcome

The owner authorized one more controlled window under the same hard limits, reported current Handovr-only OpenAI usage of USD 0.001 and confirmed that both callers and the observer were ready. Both callers confirmed private delivery of fresh one-time invitations for the two independent staging interviews. Preflight verified the guarded voice Preview `dpl_7PcXsQx7rkJh4UJwJ1GdaLBUNhBW`, all 18 deny-by-default route cases, and Studio and worker protection. Twilio posted USD 0.396 before cutover. The USD 0.420 historical Relay reserve and USD 0.60 proposed run reserve left provisional exposure at USD 1.416 against USD 2. The OpenAI plan reserved USD 0.20 for the run and USD 0.020 for the earlier canceled request, totaling USD 0.221 against USD 0.25.

| Event on 2026-12-09 SAST | Observed                                                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 19:18:39                 | Verified both Twilio POST callbacks at the M6 voice origin.                                                                                             |
| 19:19:03–19:19:56        | First completed inbound call `5db9672ecb37`, 53 seconds.                                                                                                |
| 19:20:16–19:20:55        | Second completed inbound call `7f91279b5314`, 39 seconds. It started 20 seconds after the first ended.                                                  |
| 19:21:00                 | Both original M1 HTTPS POST callbacks were restored and verified, 141 seconds after cutover. An independent read verified the restored callbacks again. |

Staging recorded two closed inbound events and six rejected admission attempts. Neither invitation bound an interview. Both interviews remained in created state with consent pending, and there were zero active Relay sessions, turns, OpenAI discovery requests, generation jobs and artifact attempts for the test. The authorization was used for exactly two inbound calls with no redials or artifact dispatch.

| Item                               | Result                                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| M1-LA-001 active concurrency       | Pending. The provider call intervals did not overlap and neither call reached Relay.                          |
| M1-LA-002 caller-perceived latency | Pending. No Relay response was available to measure. Sample count is zero, so median and P95 are unavailable. |
| M1-LA-004 silence closure          | Pending. Neither call reached a consented Relay session.                                                      |
| Integrated artifact generation     | Pending. There was no eligible interview evidence or generation job.                                          |

At 19:21:49 SAST, Twilio still showed USD 0.396 cumulative posted and neither test call showed a price. The two call records show 92 seconds total, estimated as two billed toll-free minutes at USD 0.022 per minute. Reserve USD 0.044 for the second run until the charge posts. Provisional cumulative Twilio exposure including the historical reserve is USD 0.860. There were zero additional OpenAI requests.

### Admission diagnosis

At 19:24 SAST, read-only [Twilio Call Events](https://www.twilio.com/docs/voice/api/call-event-resource) accounted for all six admission requests. Both calls received the M6 invitation prompt, three HTTP 200 admission reprompts, and an HTTP 204 terminal status response. No response offered the consent prompt.

| Call reference | Three admission inputs in order                                                 |
| -------------- | ------------------------------------------------------------------------------- |
| `5db9672ecb37` | The same nonmatching 12-digit input twice, then an empty submission.            |
| `7f91279b5314` | A nonmatching 12-digit input, a one-digit submission, then an empty submission. |

None of the nonempty inputs matched either second-run invitation or either expired first-run invitation. An independent read of the isolated M6 database confirmed the locally issued codes matched the stored invitation verifiers, both invitations were issued before cutover and remained unexpired through restoration, and neither was locked or consumed. The callbacks reached M6 during that interval and each carried a valid-shaped callback step. All six admissions lacked an exact eligible code. The events show what Twilio delivered, while the origin of the wrong or incomplete entries remains unverified.

The operator reported using the legacy `handovr-m1-private-invite.ps1` helper. Static inspection confirmed that it invokes the M1 API checkout, reads the original operator configuration, checks the retained M1 public origin and database identity, and passes that database URL and invitation verifier to the generator. An invitation from that helper will fail M6 admission because M6 uses its own staging database and verifier. This accounts for the environment mismatch if those codes were handed to the M6 callers. The event evidence does not associate a particular submission with a specific M1 invitation. No script was executed and no invitation values were inspected.

Before another authorized run, rehearse the private handoff and exact 12-digit entry with both callers. Ask each caller to check their current code against their private source, including any leading zeros, then wait for the prompt and enter all 12 digits on the in-call keypad. The diagnosis placed zero calls and confirmed both M1 POST callbacks were still restored. No invitation values or callback tokens were retained in the evidence.

## Controlled run 3 outcome

On December 9, 2026, both callers had fresh invitations issued through M6 Studio and passed the offline 12-digit keypad rehearsal, including leading zeros. The extra QA invitation expired at 20:11:34.404 SAST. Before cutover, the isolated staging database showed exactly two usable invitations, both issued after that expiry. Both callers and the observer were confirmed ready. The guarded voice Preview `dpl_7PcXsQx7rkJh4UJwJ1GdaLBUNhBW` used commit `5c4838d085242e956a65d7e59f2c8a34c3fc5148`, with a 160-second session cap and at most five discovery requests per call. Studio and artifact dispatch remained protected.

Both Twilio POST callbacks were verified at M6 at **20:15:03.545 SAST**. Both original M1 HTTPS POST callbacks at `/api/voice/inbound` and `/api/voice/status` were restored and verified at **20:18:17.505 SAST**, 194 seconds after cutover. Independent Twilio reads confirmed restoration at 20:18:43.835, 20:19:24.069 and 20:22:12.760 SAST.

| Caller and hashed call reference | Twilio call in SAST        | Relay in SAST                          | Durable outcome                                                                                                       |
| -------------------------------- | -------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| A `5fd189d3eed6`                 | 20:15:42 to 20:16:50, 68 s | 20:16:34.456 to 20:16:50.558, 16.102 s | Admitted and consented. Disconnect recorded as interruption. Two persisted turns and one timed-out discovery request. |
| B `6847838c8fa8`                 | 20:16:54 to 20:18:14, 80 s | 20:17:42.601 to 20:18:14.092, 31.491 s | Admitted and consented. Disconnect recorded as interruption. One persisted turn and zero discovery requests.          |

The scoped staging records show zero rejected admissions and zero scope mismatches. Only A queued a generation job. After routing restoration, one protected artifact dispatch returned HTTP 200 and committed all six fallback artifacts in one worker attempt. The batch contains business rules, an interview summary, a knowledge document, a knowledge gap report, a knowledge graph and a process workflow. The database confirmed zero structured source claims, zero evidence links and zero artifact model invocations. The discovery request used `gpt-4.1-mini-2025-04-14` with prompt version `business-process-analysis-v3` and recorded no token or cost receipt. No calls or dispatches were retried.

| Acceptance gate                             | Result                                                                                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M1-LA-001 concurrent active Relay sessions  | Pending. The carrier calls were sequential, and B entered Relay 52.043 seconds after A left it. Both calls independently passed admission and consent. |
| M1-LA-002 caller-perceived response latency | Pending. The observer's timing was unconfirmed. There are zero verified samples, so median and P95 are unavailable.                                    |
| M1-LA-004 silence closure                   | Pending. B disconnected after 31.491 seconds of Relay, before the configured 45-second silence interval could elapse.                                  |
| Integrated artifact generation              | Partial. Dispatch, validation and persistence of six fallback artifacts passed. Live synthesis and claim-linked artifacts remain pending.              |

At 20:11:51 SAST, Twilio showed USD 0.506 posted since December 8 at 00:00 UTC and USD 0 separately posted for Relay. The pre-cutover ceiling check included USD 0.420 reserved for historical Relay usage, USD 0.044 for earlier unposted calls and USD 0.60 for the run, for USD 1.570 against the USD 2 ceiling. The owner reported USD 0.001 in Handovr-only OpenAI usage before the run, with no known unposted usage. The check included a USD 0.020 historical reserve and USD 0.20 for the run, for USD 0.221 against the USD 0.25 ceiling.

At 20:22:12 SAST the Twilio ledger still showed USD 0.506 and neither call showed an individual price. Reserve an estimated USD 0.228 for this run, comprising four rounded toll-free minutes at USD 0.022 and two rounded Relay minutes at USD 0.07. The timed-out OpenAI discovery request may have incurred usage. The application recorded no usage receipt and the project key could not read organization costs. The artifact dispatch made zero provider invocations.

### Discovery timeout diagnosis

The scoped M6 staging trace for A recorded authority loading at 30.3 ms and context assembly at 0.6 ms. One model invocation was started locally. The invocation stage took **6,503.3 ms** and returned `timeout`, consistent with the **6,500 ms** OpenAI deadline. The full discovery turn finished in 6,630.5 ms. The durable trace moved from `model_requested` to `model_responded` with outcome `timeout` and then `turn_finished`. No proposal was validated or applied. The trace confirms the local timeout while awaiting the Responses API result. It cannot distinguish transport delay, provider processing or response-body delay.

The Vercel voice Preview logged the SME turn and a Relay disconnect in the same interval, followed by the signed terminal callbacks. The evidence contains no HTTP response or token receipt for the model request, no documented rate limit and no Function-duration failure. There is no verified audible discovery reply. The fallback artifact batch followed from zero applied claims.

An offline replay of the production Responses adapter timed out after 6,501 ms both while waiting for HTTP headers and while reading the response body. External cancellation returned `cancelled` after 123 ms. Each case invoked the stub once, with zero provider requests. The 157 targeted adapter, voice protocol and discovery graph tests passed. If another observation needs a real model, add redacted timing at request start, HTTP headers and body completion, capturing status, any provider request ID and which abort signal fired. Time the approved synthetic input without a call first, with a separate usage check and authorization. Keep the existing timeout and request caps while investigating. [Discovery adapter](../../apps/api/src/discovery/model-adapter.ts) · [Discovery execution deadline](../../packages/discovery/src/discovery-graph.ts)

For each run, record the exact SHA, deployment ID, runtime limit, model and prompt version, conditions, synthetic caller aliases and cumulative cost. Use hashed provider call and Relay references, scoped interview references, activation and completion timestamps, consent decisions, turn counts, discovery revisions and terminal cause. Record the overlap and the SQL check for cross-session references. Report each caller-side latency sample, measurement conditions, valid sample and call counts, exclusions, min, max and the median and P95.

M1-LA-003 preserves the narrow exact-charge and promotional-credit exception. M1-LA-005 preserves the existing route. Historical backend timings and sequential calls remain in the [M1 acceptance report](M1-LA-R01-final-live-acceptance.md). Follow the [M6 operator runbook](../runbooks/m6-live-acceptance.md).

## M6-B read-only follow-up

The scoped operation had a canonical timeout decision at 20:16:50.517 SAST and no attached assistant turn. The SQL closure record followed at 20:16:50.563 SAST. The run still has zero qualifying caller-side latency samples and unknown provider completion and usage. The separately approved no-call diagnostic is the proposed next provider measurement. [M6-B investigation](M6-B-discovery-timeout-investigation.md)
