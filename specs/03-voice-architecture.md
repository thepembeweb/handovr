# Voice architecture and Twilio spike
HND-VOICE-001 | Proposed | 2026-12-08

## Sources
- https://www.twilio.com/en-us/blog/developers/tutorials/building-blocks/getting-started-voice-ai
- https://www.twilio.com/en-us/blog/voice-ai-assistant-openai-realtime-api-node
- https://www.twilio.com/docs/ai
- https://twilio.devpost.com/resources
Use linked official Conversation Relay onboarding, TwiML, WebSocket protocol, voice configuration and OpenAI starter tutorials to verify exact payload schemas before implementation.

## ADR-001 (proposed)
Conversation Relay + text OpenAI model + LangGraph.js. Managed STT/TTS/turn-taking with text evidence and deterministic application policy. Agent Connect fallback if live spike fails; evaluate its SDK and supported callbacks before switching. Media Streams + Realtime is viable but requires audio bridge, playback accounting and independent transcript correctness; SIP is not needed. Do not implement four adapters. Twilio AI docs also expose coding MCP/skills; optional development aids, not runtime dependencies.

## Architecture
```mermaid
flowchart TD
 A[Expert phone] <--> B[Twilio Voice]
 B <--> C[Conversation Relay]
 C <--> D[Fastify WSS adapter]
 D <--> E[LangGraph interview engine]
 E <--> F[OpenAI structured text model]
 E --> G[(MongoDB)]
 G <--> H[Artifact job worker]
 H --> F
 I[React Studio] <--> J[REST API]
 J <--> G
```
Single Node service with REST/WSS and supervised durable worker for MVP; React static assets may be served together. Managed MongoDB. Container host with stable public TLS/WSS and no short request timeout; provider selection pending spike. No serverless-only endpoint assumption. No AgentContext dependency.

## Call admission and lifecycle
Verify signed Twilio inbound HTTP and WebSocket handshake against configured public URL (not untrusted Host); reject invalid signatures. Use TwiML Gather DTMF for expiring one-use code and explicit consent before connecting voice AI; verify actual provider behavior during spike. Store only hashed code, lockout, expiry, CallSid binding; atomic consume. Consent refusal ends call without discovery transcript. Bind relay setup identifiers to admitted call and one active session; authenticate status callbacks; dedupe terminal events. No persistent audio. Keep provider-specific messages within adapter. Normalize setup, final transcript, interruption, disconnect, error and terminal status; distinguish partial from completed input. Exact provider schemas must be pinned to docs and tested; no invented events.

## Turn authority
Persist final user turn before analysis; validate model output, source IDs, revisions and scoped entity IDs; deterministic apply of claim/gap/coverage changes. One active turn per session with cancellation/generation epoch. On interruption stop sending superseded response, record actual delivery as known/partial/unknown (never mark generated text heard without evidence), discard stale response generation; preserve valid user evidence exactly once. Do not let LLM directly mutate DB or choose arbitrary tools. One question per turn; explicit stop overrides coverage. Queue artifact job idempotently after closure; interruption/disconnect preserves completed input; label incomplete interview. Bounded timeout/retry with safe spoken recovery; no fabricated facts. 
## Spike acceptance (M1)
Provision Twilio account/number and test from South Africa and judge-accessible route; check actual country constraints, international dialing, costs, concurrent sessions. Deploy real WSS endpoint, validate signatures/DTMF consent and bindings; real inbound call with text model; test silence, barge-in, disconnect, duplicate callback, invalid code/signature, model timeout, 15-minute limit. Capture redacted trace and latency from end of speech to first audible response where measurable (report proxy separately); targets median <=2s/p95 <=4s, report sample size. Test two simultaneous calls. Measure per-minute and token spend. Confirm supported voice/language and provider data processing settings. No claims of live acceptance without actual evidence. If slow, first optimize structured model latency and context; consider separate response/extraction path only with explicit ordering and consistency tests.
## Security
TLS, strict payload/size checks, authenticated admin routes, rate limits, per-call budget, synthetic data, no exposed secrets, redacted logs, retention/deletion policy, no persistent audio. Provider credentials in host secret store; documented env example with placeholders only.
