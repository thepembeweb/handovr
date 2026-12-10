# M6-B3 streaming latency diagnostic

## Baseline and scope

Accepted `main` is `2e176064a81cd48f0f3e8eabdf8b5fa143548d69`, the merge of the latency investigation runbook. GitHub Actions CI #64 completed its validation job successfully. The assigned branch is `m6-b3-streaming-latency-diagnostic`. The checkout is `C:\Users\pembe\.codex\worktrees\m6-b3-streaming-latency-diagnostic\handovr`. [Post-merge CI](https://github.com/thepembeweb/handovr/actions/runs/48499548151) · [Accepted runbook PR](https://github.com/thepembeweb/handovr/pull/15)

The operator CLI defaults to the offline non-streaming envelope. `--profile openai-6-luna-discovery-v1 --stream` selects the offline streaming envelope. The explicit live admission still requires a clean source SHA, execution outside CI, owner approval, reconciled usage and verified amounts. The dedicated transport and SSE decoder are outside the deployment dependency graph. Both Vercel package builds assert that exclusion. Production continues to use complete responses and its 6,500 ms model deadline.

The accepted Luna screen measured 11,767.555 ms overall and 11,716.698 ms from submission to headers, with 1,218 input and 724 output tokens, an exact returned model and a valid proposal. The historical GPT-4.1 mini screen measured 15,028.007 ms overall and 14,991.822 ms from submission to headers. Both observations exceeded the production model deadline. Their pre-header intervals leave provider admission, inference, buffering and transport contributions unresolved. [Luna screening](M6-B2-LA01-luna-discovery-screening.md) · [Legacy diagnostic](M6-B-LA01-openai-discovery-diagnostic.md)

## Request and protocol

The first supplier-onboarding turn in `complete-process` uses the production request builder with `business-process-analysis-v3`, the existing strict schema, GPT-6 Luna with reasoning effort `none`, a 2,200-token ceiling, `store: false` and empty tools. The offline assertion deep-compares the requests after removing `stream: true`. The legacy envelope is 7,849 bytes, the full Luna envelope is 7,866 bytes and the streaming Luna envelope is 7,880 bytes.

Protocol documentation observed 2026-12-10 confirms Luna supports streaming and structured outputs. The Responses API uses UTF-8 server-sent events over HTTP. The decoder handles a leading BOM, CR, LF, CRLF, split UTF-8 and JSON, multiple events per chunk, multiline data and blank-line delimiters. Comments and SSE fields used for reconnection are ignored. The operator tolerates the OpenAI client end marker after a terminal event. It requires clean EOF before success and rejects a partial event at EOF. [Streaming guide](https://developers.openai.com/api/docs/guides/streaming-responses) · [Event reference](https://developers.openai.com/api/reference/resources/responses/streaming-events) · [Luna capabilities](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Responses create](https://developers.openai.com/api/reference/resources/responses/methods/create) · [SSE standard](https://html.spec.whatwg.org/multipage/server-sent-events.html#parsing-an-event-stream) · [OpenAI Node streaming implementation](https://github.com/openai/openai-node/blob/main/src/core/streaming.ts)

| Bound                    |        Limit | Accounting                                                             |
| ------------------------ | -----------: | ---------------------------------------------------------------------- |
| Decompressed stream      |        4 MiB | All received HTTP body bytes                                           |
| Individual event         |      256 KiB | UTF-8 bytes of joined data lines                                       |
| Pending incomplete block |      512 KiB | Framing bytes processed since the last delimiter, with CRLF normalized |
| Dispatched data events   |        4,096 | Includes unknown events and an optional end marker                     |
| Assembled proposal       | 26,400 bytes | Deltas, finalized text and extracted terminal text                     |
| Final response object    |      128 KiB | UTF-8 bytes after JSON serialization                                   |
| Redacted observations    |           15 | Fixed milestones, bounded failure and local settlement                 |

The limits allow framing, metadata and default obfuscation around the existing output ceiling. A violated bound rejects the response, requests cancellation if the reader is open and preserves confirmed observations and safe accounting. The production response and proposal size checks retain their existing limits.

The parser reads `response.created` and `response.in_progress` for intermediate response IDs and reported model identity. It associates output-item and text events by index and item ID. The diagnostic requires increasing application-event sequence numbers and allows gaps. Reasoning and supplemental events supply zero answer text and zero proposal authority. Additive event types within the framing and sequence bounds may be ignored before the terminal response. Once the first terminal response arrives, known and unknown dispatched application events fail as `stream_after_terminal`, preserving the first terminal observation and accounting. A documented `error` without a response object settles as a provider failure. [R01 terminal policy](M6-B3-R01-streaming-terminal-integrity-and-submission-fencing.md#m6-b3-001-terminal-integrity)

Only the response embedded in `response.completed` can supply a successful structured proposal. The shared envelope policy admits exactly one final assistant message and one text part. The transport checks available text and item references against that response. The shared accounting policy checks exact `gpt-6-luna` identity and the authoritative terminal receipt. Invalid counts reject the envelope, an absent receipt leaves usage unknown, and valid usage from failed or incomplete responses and invalid proposals remains available. Intermediate receipts do not accrue usage. Service-tier uncertainty, cache writes and unresolved identity follow the existing pricing-attribution rules. The redacted output contains allowlisted observations, status, counters and accounting. Generated text, raw response objects, reasoning, credentials and provider error strings stay out of the result. [R01 identity and accounting policy](M6-B2-R01-provider-identity-and-usage-accounting-integrity.md)

## Timing and cancellation

One 20-second monotonic budget begins before preparation and covers request construction, adapter entry, submission, headers, reading, decoding, metadata checks and strict proposal validation. The final budget check immediately precedes the transport call. A captured monotonic timestamp records actual local entry before any supplementary submission observation. An invoked transport that throws synchronously counts once. [R01 submission boundary](M6-B3-R01-streaming-terminal-integrity-and-submission-fencing.md#m6-b3-002-submission-fencing) An independent cancellation race settles locally even when fetch or a body reader ignores cancellation. The runner signals the transport, requests reader cancellation and seals observations at settlement. Local settlement leaves upstream execution and billing unknown unless a receipt was already confirmed. Each execution admits at most one request and zero retries.

| Metric                               | Observation                                                                                              |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Submission to headers                | Local fetch submission to observed HTTP response headers                                                 |
| Submission and headers to first text | First nonempty `response.output_text.delta` from each origin, including a JSON structural fragment       |
| First text to final text             | First nonempty delta to the documented `response.output_text.done` event                                 |
| Terminal response                    | Origin-relative dispatch time of the terminal event, recorded after decoding and identifying it          |
| Stream closure                       | EOF observed locally, including the interval from terminal dispatch to EOF                               |
| Final validation                     | Terminal decoding and metadata durations, then the post-EOF envelope, proposal parse and schema duration |
| Overall diagnostic                   | Initial local monotonic timestamp to diagnostic settlement                                               |

The diagnostic also exposes adapter entry, first body bytes and first SSE data dispatch. Missing observations and intervals appear as `null`. Complete structured output is available at the successful terminal event and accepted only after closure and validation. Meaningful caller-facing response requires later authoritative application, question selection, persistence and audible delivery. This package records standalone timing only.

## Offline compaction replay

```powershell
pnpm --filter @handovr/api discovery:compaction
```

The replay uses eight nominated eligible turns and two zero-invocation controls. Its three variants run through the existing Responses adapter with a scripted transport and through deterministic discovery application. Outcomes, question selection, qualifications, claims, gaps, contradictions, coverage, closure and full simulated snapshots matched the gold-backed baseline. The `commit_unconfirmed` and `invalid_evidence` failures remain expected. Explicit termination and pre-consent rejection still invoke the model zero times. Short references change only proposal-local IDs and their references, preserving persisted claim, gap and source-turn references.

| Representation                             | UTF-8 bytes | Local tokens |
| ------------------------------------------ | ----------: | -----------: |
| Indented JSON                              |       8,755 |        2,403 |
| Compact JSON                               |       6,328 |        1,571 |
| Compact JSON with sequential proposal refs |       6,223 |        1,564 |

Local `tiktoken` 0.12.0 with the cached `o200k_base` vocabulary reproduced the historical counts exactly. Without a local tokenizer or vocabulary, the command emits bytes and `null` tokens. The observations concern synthetic serializations. Live formatting and latency effects remain unknown. [Historical comparison](../runbooks/m6-luna-latency-optimization.md#offline-compaction-result)

## Validation and source review

The local repository suite passed all 756 tests, including 63 new synthetic streaming cases and all 184 disposable PostgreSQL integrations, with zero skips. The initial parallel Windows run hit process and database lock timeouts; a full rerun with one Vitest worker per package passed with the repository's existing timeouts. All four Chromium scenarios, 24 historical discovery scenarios and 11 artifact scenarios (three positive and eight adverse) passed. Formatting, lint, typecheck and build passed. The standard and voice-only Vercel package smoke passed, including credential-free startup and Studio anti-framing. The protected durable smoke passed for legacy and Luna using disposable databases and scripted Responses. The offline envelope and compaction commands used zero live provider submissions. The staged changes passed a targeted credential scan.

Exact-head hosted evidence belongs to the draft PR checks so updating this record does not replace the checked commit. The streaming probe required separate owner authorization.

## Future one-request probe

The prepared command and interpretation procedure are in the operator runbook. The conservative Standard-tier estimate with 30-minute cache writes and a 10,000-token padded input allowance is USD 0.00235. The proposed USD 0.003 planning reserve is separate from provider billing. Refresh project-only expenditure and outstanding reserves, model access, service tier, cache-write rates, input allowance and the incremental estimate before seeking separate owner authorization. Historical screening figures were USD 0.001 posted, USD 0.051 in unresolved reserves and USD 0.198 provisionally remaining. The cumulative ceilings remain USD 0.25 for OpenAI and USD 2 for Twilio. [Operator procedure](../runbooks/m6-discovery-latency-diagnostics.md#future-luna-streaming-probe) · [Historical ledger](M6-B2-LA01-luna-discovery-screening.md#post-run-expenditure)

## LA01 execution

The separately authorized standalone probe produced a valid proposal with exact Luna identity and clean stream closure in 7,256.751 ms. First text arrived at 3,063.517 ms. The valid usage receipt retained known counts with unresolved pricing. The evidence supports preparing a separately authorized schema-preserving compactness comparison. [Controlled streaming probe](M6-B3-LA01-luna-streaming-probe.md)
