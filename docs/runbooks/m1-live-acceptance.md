# M1 controlled live acceptance

Use the provisioned number from the private project configuration. Obtain owner approval for the caller, calls, and spend. Use only the synthetic business process. Keep the existing Twilio credit available for the demo and judging.

| Test | Action                                                                                                                                     | Evidence                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| A    | Generate an invite, call, enter it, accept disclosure, answer the greeting with a synthetic process, hear an OpenAI follow-up and hang up. | Signed admission and consent, WSS setup, audible response, one scoped completed turn, and terminal state. |
| B    | Try an expired invite once.                                                                                                                | No Relay or OpenAI invocation.                                                                            |
| C    | Speak while the assistant is answering and then give a new answer. Use 9 to withdraw.                                                      | Interruption trace, stale output suppressed, current response, and withdrawn consent.                     |
| D    | Deploy with a shortened cap for a controlled call.                                                                                         | Duration event, signed closing webhook, and completion before the Function timeout.                       |
| E    | Use two invites and two authorized callers with overlapping calls.                                                                         | Two session traces within budget and scope isolation.                                                     |
| F    | Correlate the HTTP Function and separate WSS Function for one call.                                                                        | Signed admission and consent held in SQL across invocations.                                              |
| G    | Enqueue one harmless job and invoke bounded dispatch with the browser closed.                                                              | Leased attempt, completion timestamp and no second completion.                                            |

Record date/time, exact commit, deployment ID and URL, plan, runtime, region, duration limits, synthetic caller alias, call scenario, expected and actual behavior, lifecycle outcome, evidence IDs, known failures and limitations. Use redacted call IDs. Check Twilio call and Conversation Relay usage and actual charges in the console. Retain no persistent audio and omit raw codes, prompts, transcripts, telephone information and secrets from acceptance traces.

On the already approved calls, check that DTMF 9 arrives after the disclosure, ends discovery, and records withdrawal even if the call finishes at the same time. In a separate ordinary hangup after a complete answer, compare the last completed prompt and final SQL turn. Verify the short requested duration ends the call even when it is below the deployment cap. Use the deployed dispatch checks in the Vercel runbook. The repeatable race permutations belong in the local suite.

Log samples contain transcript-to-request, request-to-complete-response and response-to-first-text milliseconds. These are backend timings. Time end-of-speech to first audible reply independently during the test, without a recording. Record measurement method and sample count. Compare with the 2-second median and 4-second p95 targets only with the observed sample count and disclose the limits of a small sample.

Published US rates on 2026-12-08 were USD 0.07 per Conversation Relay minute plus USD 0.022 per inbound toll-free minute. Three billable minutes of each would be approximately USD 0.276 before rounding, taxes or other fees. Check actual project charges and promotional-credit eligibility. OpenAI logs token counts and a list-rate estimate for successful responses.

- [Twilio US Voice pricing](https://www.twilio.com/en-us/voice/pricing/us)
- [OpenAI model pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini)
