# M6-B3-R01 streaming terminal integrity and submission fencing

## Candidate

The reviewed and effective remediation baseline is `d07497036a15e3099a51562404ba248bd8b0c77c`. The local and fetched branch tips matched exactly, with zero intervening commits. The accepted main baseline is `2e176064a81cd48f0f3e8eabdf8b5fa143548d69`. R01 uses the existing branch `m6-b3-streaming-latency-diagnostic` and Codex worktree `C:\Users\pembe\.codex\worktrees\m6-b3-streaming-latency-diagnostic\handovr`. [Draft PR #16](https://github.com/thepembeweb/handovr/pull/16) · [Reviewed-head CI #65](https://github.com/thepembeweb/handovr/actions/runs/48503888739)

| Finding   | Resolution                                                                             | Source evidence                                                                                                                             | Regression evidence                                                                        | Status   |
| --------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------- |
| M6-B3-001 | Enforce one application-event boundary and retain the original terminal evidence       | [ResponsesStream.receive](../../apps/api/src/discovery/diagnostic-stream.ts)                                                                | [Terminal application-event boundary tests](../../apps/api/tests/discovery-stream.test.ts) | Resolved |
| M6-B3-002 | Fence the actual transport invocation and account for it independently of observations | [Stream transport](../../apps/api/src/discovery/diagnostic-stream.ts) · [Diagnostic settlement](../../apps/api/src/discovery/diagnostic.ts) | [Standalone streaming deadline tests](../../apps/api/tests/discovery-stream.test.ts)       | Resolved |

## M6-B3-001 terminal integrity

On the reviewed head, an injected completed response followed by an unknown JSON event in the same chunk returned `ok` with provider completion and proposal schema validity both true. The unknown event went through the additive-event branch even though a terminal response had already been established.

One guard now precedes application event decoding and dispatch. A complete, failed or incomplete response establishes the boundary. All later dispatched application events fail as `stream_after_terminal`, including unknown types, metadata, reasoning, additional output, provider error events and repeated or contradictory terminals. A standalone provider `error` without an authoritative response object settles immediately as `stream_provider_error` and cancels an open reader. Additive events can be ignored before the terminal boundary after existing framing and sequence checks. They contribute zero text, model identity, accounting or tool authority.

The accepted trailing framing consists of clean EOF, SSE comments and a single optional `[DONE]` marker in an unnamed or `message` data event after a terminal response. A premature or misnamed marker fails as `stream_framing`. A dispatched frame after the marker, including another marker, fails as `stream_after_terminal`. Clean EOF remains required for proposal acceptance. OpenAI documents the application events and the Node client recognizes the marker. The SSE standard describes comments and dispatch framing. This standalone HTTP diagnostic enforces its own terminal boundary policy. Sources observed 2026-12-10. [OpenAI streaming guide](https://developers.openai.com/api/docs/guides/streaming-responses) · [Responses streaming events](https://developers.openai.com/api/reference/resources/responses/streaming-events) · [OpenAI Node marker handling](https://github.com/openai/openai-node/blob/main/src/core/streaming.ts) · [SSE framing standard](https://html.spec.whatwg.org/multipage/server-sent-events.html#parsing-an-event-stream)

On a trailing application-event failure, the report retains the first provider status, terminal timing, safe model assessment, valid usage and pricing attribution. HTTP status and observed provider completion may still be confirmed. Proposal acceptance stays unreached and the overall run fails. The runner cancels the local reader if open and redacts the rejected event. Synthetic regressions cover same-chunk, separate and fragmented frames, all terminal dispositions and accepted termination framing.

## M6-B3-002 submission fencing

On the reviewed head, a synthetic observer ran before the transport invocation. It advanced the monotonic clock to the 20-second cutoff without delivering a timer callback. The transport was still invoked once at the cutoff and the diagnostic subsequently timed out.

The diagnostic builds the request and captures the monotonic submission timestamp just before checking the existing `createDiscoveryModelDeadline` authority. After a successful check, it immediately calls the transport. It records the timestamp and publishes the optional `http_submitted` observation after the call is entered and before awaiting headers. Entry accounting comes from this confirmed local invocation. A synchronous exception counts as one invocation, as does an asynchronous rejection. In both cases absent headers and unknown usage remain distinct from local entry. An observation failure can remove the optional event without losing the count or submission-to-headers origin when headers arrive.

A pre-entry timeout or external cancellation records zero submissions and leaves HTTP submission unobserved. Tests advance the monotonic clock during preparation and observation processing, exercise cancellation at both points and verify the final check before transport. The same deadline and independent interruption race bound non-cooperative requests, cancel open readers and seal settled observations against late results. A local invocation alone leaves provider receipt and billing unconfirmed. The runner makes at most one request with zero retries.

## Validation and package isolation

The baseline had 756 repository tests, including 63 streaming cases and 184 disposable PostgreSQL integrations. The R01 local suite passed all 788 tests with zero skips, including 95 streaming cases and all 184 PostgreSQL integrations. The focused streaming, deadline and accounting run passed 188 tests. Existing Windows CLI and Studio tests exceeded the five-second Vitest harness timeout on the first run. The full rerun passed with one worker per package and a 15-second local Vitest timeout. Repository assertions and the application deadlines stayed in force. Exact-head hosted results are recorded on the draft PR. Independent source re-review is pending.

All four Chromium scenarios, 24 historical discovery scenarios, three positive and eight adverse artifact cases passed. Frozen install, formatting, lint, typecheck, build, the offline envelopes, the discovery simulation, compaction replay, whitespace and the targeted credential scan passed.

Both Vercel builds passed the inventory guard for operator diagnostics, the parser, offline compaction and evaluation fixtures. Both package smokes passed, including credential-free startup and Studio anti-framing. Legacy and Luna protected durable smokes passed with disposable PostgreSQL and scripted inference. Production discovery uses its existing complete-response adapter and 6,500 ms deadline.

## Offline request parity and replay

The accepted supplier request remains 7,866 bytes in non-streaming Luna mode and 7,880 bytes in streaming mode. The sole structural difference is `stream: true`. The offline compaction replay uses eight eligible turns and two zero-invocation controls. It compares gold outcomes, expected failures and simulated durable snapshots with no provider traffic.

| Representation                                 | UTF-8 bytes | Local tokens |
| ---------------------------------------------- | ----------: | -----------: |
| Indented                                       |       8,755 |        2,403 |
| Compact                                        |       6,328 |        1,571 |
| Compact with shorter proposal-local references |       6,223 |        1,564 |

The token counts use `tiktoken` 0.12.0 with the local `o200k_base` vocabulary. Historical non-streaming measurements remain in the original acceptance record. Streaming latency remains unmeasured, and the upstream cause of M6-LIVE-001 remains unresolved. [Historical diagnostic and replay evidence](M6-B3-streaming-latency-diagnostic.md)

## Prepared future probe

M6-B3-LA01 remains a separate one-request streaming probe with GPT-6 Luna `openai-6-luna-discovery-v1`, reasoning effort `none`, `business-process-analysis-v3`, the first `complete-process` supplier-onboarding turn, a 2,200-token output ceiling and a 20-second local observation window. The conservative estimate is USD 0.00235 and the planning reserve is USD 0.003.

```powershell
pnpm --filter @handovr/api discovery:envelope --execute-live --profile openai-6-luna-discovery-v1 --stream --confirm-owner-approval --confirm-usage-reconciled --remaining-usd $verifiedRemainingUsd --verified-estimate-usd $verifiedEstimateUsd
```

Before using the command, refresh Handovr-only posted usage and unresolved reserves, verify project access, service-tier and cache-write rates, padded input allowance, incremental estimate and remaining budget, then obtain separate explicit owner authorization. The reserve is a planning figure. [Operator procedure](../runbooks/m6-discovery-latency-diagnostics.md#future-luna-streaming-probe)
