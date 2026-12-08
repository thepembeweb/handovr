# ADR 002 · Conversation Relay for M1

Decision reviewed against provider documentation on 2026-12-08. Production and live acceptance remain open.

Twilio sends signed form-encoded webhooks. Fastify verifies the canonical HTTPS origin and exact external request target with the Twilio SDK. It verifies the account SID and checks the assigned number on inbound. The webhook returns DTMF Gather for admission and then for consent. Accepting the disclosure allows TwiML to connect through WSS. Pressing 9 withdraws consent. Hanging up ends the session. The Connect action supplies a brief closing message and hangs up.

The upgrade verifies `X-Twilio-Signature` against the configured WSS URL and Twilio's documented slash variant. The first frame must be `setup` with the assigned account, admitted call, Relay session SID and the setup binding from the signed consent callback. PostgreSQL claims one authoritative session. The XML requests DTMF and caller input during speech. The SDK's generated boolean type for `reportInputDuringAgentSpeech` differs from the provider enum. The regression test verifies the serialized `any` value.

Relay sends `prompt` with a `last` flag. A final prompt becomes a scoped SME turn, written before model invocation. Partial prompts never create evidence. During establishment, a bounded provisional queue holds completed prompts until durable binding and eligibility succeed. Promotion retains receipt time and ordering and rejects frames at or before the stored activation boundary. Failed or cancelled setup discards the queue with a redacted outcome. [Connection phases and setup race](m1-persistence-slice.md#session-establishment-and-bounded-shutdown-after-m1-r02) Reconnect remains disabled. Twilio currently documents an opt-in automatic reconnect feature with buffered event replay. M1 has no resume contract or provider event IDs. The owned socket assigns monotonic frame sequence numbers and uses `voice:<relay SID>_<sequence>` as the durable turn key. An application retry of the same frame is idempotent. Separate frames with the same text are distinct events because a caller can repeat an utterance and Relay does not document a stable prompt ID.

Application speech uses the documented `text` message with `last: true`. A completed OpenAI response is sent as one bounded text message. `interrupt` says the caller spoke over TTS. The application cancels the model request and invalidates its generation before another response can be sent. Assistant output is stored as generated, pending, or failed. An interruption sets an interruption timestamp for the most recently queued response. The system cannot establish which speech the caller heard. Relay returns control to Twilio via `end` and the Connect action. A bounded evidence-only path can preserve completed frames captured before an ordinary disconnect. The privacy gate closes immediately on DTMF 9. [M1 persistence and lifecycle](m1-persistence-slice.md#lifecycle-and-evidence-boundaries-after-m1-r01)

The conversational spike uses OpenAI Responses API with `gpt-4.1-mini-2025-04-14`, `store: false`, zero tools, no retries, a 6.5-second default timeout, 100 output tokens, up to four recent SME utterances capped at 1,200 characters each, and a default budget of 16 model requests per call. Caller text stays in user messages. The model produces speech only. While a request is active, one cancellable check at a time verifies the durable session, consent, revision and deadline. The default interval is 500 milliseconds. A transient database failure aborts the generation and closes local discovery. A read already in flight is bounded by the database timeout and its result is discarded when the generation ends. Local HTTP abort does not confirm that OpenAI stopped execution or billing. GPT-4.1 mini list rates were USD 0.40 per million input tokens and USD 1.60 per million output tokens. Usage-derived estimates use those rates. A model failure falls back to a brief deterministic question while consent and session checks still hold.

## References verified on 2026-12-08

- [Twilio Building with AI](https://www.twilio.com/docs/ai)
- [Twilio Voice AI integration paths](https://www.twilio.com/en-us/blog/developers/tutorials/building-blocks/getting-started-voice-ai)
- [Twilio Realtime API example using Media Streams](https://www.twilio.com/en-us/blog/voice-ai-assistant-openai-realtime-api-node)
- [Conversation Relay onboarding and handshake](https://www.twilio.com/docs/voice/conversationrelay/onboarding)
- [Conversation Relay WebSocket messages](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages)
- [Webhook signatures and WSS slash variant](https://www.twilio.com/docs/usage/security#validating-requests)
- [TwiML Gather](https://www.twilio.com/docs/voice/twiml/gather)
- [TwiML Connect](https://www.twilio.com/docs/voice/twiml/connect)
- [TwiML ConversationRelay](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay)
- [OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)
- [GPT-4.1 mini model and pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini)
