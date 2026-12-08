# M1 live Twilio integration acceptance

Status for the draft candidate on 2026-12-08. Source validation is separate from provider acceptance.

## Candidate and source validation

Effective baseline `ae5dfe973886df864ebd263ccc713ea293512184`. GitHub `main` matched the accepted M0 merge. [Post-merge baseline CI](https://github.com/thepembeweb/handovr/actions/runs/48080761664) passed and the baseline reproduced 160 passing tests locally.

M1 adds signed inbound, admission, consent, status and Connect end routes, the native Relay stream, durable PostgreSQL admission and turn evidence, the OpenAI Responses adapter, deployment packaging and bounded dispatch. Ordinary CI uses local PostgreSQL, fixture-signed HTTP and WSS frames and a mock OpenAI transport. The PostgreSQL cases also exercise independent pools, database uniqueness, consent revisions, duration and leases. The artifact smoke test runs the actual packaged Node server locally. The draft PR records the exact test candidate and workflow run.

- [M1-R02 session establishment and bounded shutdown](M1-R02-session-establishment-bounded-shutdown.md)
- [M1-R01 voice lifecycle, consent and evidence remediation](M1-R01-voice-lifecycle-consent-evidence.md)
- [ADR 002 · Conversation Relay and model API](../architecture/adr-002-voice-integration.md)
- [ADR 003 · Vercel Function architecture](../architecture/adr-003-vercel-runtime.md)
- [M1 persistence scope](../architecture/m1-persistence-slice.md)
- [Deterministic local validation](../runbooks/m1-local-voice-testing.md)

## Provider gates

| Gate                                                   | Status                  | Evidence or missing dependency                                                                                                                                         |
| ------------------------------------------------------ | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Isolated Neon database and runtime role                | Pending operator action | Neon MCP OAuth configured locally. The isolated branch, role and pooled/direct connection strings need to be selected and verified.                                    |
| Vercel deployment, runtime, plan and actual cap        | Pending operator action | The accessible Vercel team did not list a Handovr project. Select the approved project and confirm its configuration. The Node 22 bundle requests 300 seconds for WSS. |
| Deployed WSS, cold start, idle handling and protection | Blocked                 | Requires the approved deployment with its canonical alias and provider configuration.                                                                                  |
| Twilio number routing and signed inbound call          | Pending operator action | Routing follows successful deployment validation. The operator must authorize callers and cost.                                                                        |
| Live admission, consent and withdrawal                 | Blocked                 | Requires a signed phone call. PostgreSQL and local Relay test cases cover these gates with synthetic events.                                                           |
| OpenAI response heard and durable completed evidence   | Blocked                 | Requires a consented call and configured OpenAI credentials.                                                                                                           |
| Live interruption and duration closure                 | Blocked                 | Requires a deployed Relay connection and the controlled call tests.                                                                                                    |
| Two calls and persistence across Vercel invocations    | Blocked                 | Requires a deployed instance and two authorized test callers. The persistence tests use independent local connection pools.                                            |
| Caller latency, provider usage and cost                | Blocked                 | Requires real calls and redacted provider account evidence.                                                                                                            |
| Deployed bounded dispatch                              | Blocked                 | Requires a deployed authenticated invocation and a harmless SQL job. Local dispatch and lease recovery were tested.                                                    |

Model configured by default `gpt-4.1-mini-2025-04-14`. Live call count 0 and total live call duration 0. There are zero caller-perceived latency samples. No provider usage or charges were observed. No telephone routing or paid plan changes performed. The cost figures in the operator runbook are list-price estimates.

Remaining tests and precise evidence collection steps are in the [controlled live acceptance runbook](../runbooks/m1-live-acceptance.md).
