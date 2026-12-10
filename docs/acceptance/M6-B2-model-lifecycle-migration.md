# M6-B2 model lifecycle migration

M6-B2 introduces explicit model profiles and prepares a controlled evaluation. Candidate evidence is documentary and scripted. M6-LIVE-001 remains open.

M6-B2-R01 tightened response identity and usage receipt admission and distinguished token counts from estimated cost. [Remediation findings and evidence](M6-B2-R01-provider-identity-and-usage-accounting-integrity.md)

## Baseline

PR #12 merged at `479aef5345873e87efcf1af8ebecd55bcdd823dc`. The first attempt of post-merge CI #57 failed in `studio-postgres.integration.test.ts:367`. The first artifact dispatch returned `publication_uncertain` where the test expected `succeeded`. This identifies an unconfirmed completion and reconciliation outcome. The original cause of the database commit uncertainty is unknown. The unchanged exact-baseline Studio suite passed locally against disposable PostgreSQL 17, all 12 tests. One rerun of CI #57 on the same SHA passed the full workflow. The baseline contained 607 repository tests, 179 disposable PostgreSQL integrations and zero skips. [Accepted PR](https://github.com/thepembeweb/handovr/pull/12) · [Failed attempt](https://github.com/thepembeweb/handovr/actions/runs/48410149291/attempts/1) · [Passing attempt](https://github.com/thepembeweb/handovr/actions/runs/48410149291/attempts/2)

The checkout is `C:\Users\pembe\.codex\worktrees\m6-b2-model-lifecycle-migration\handovr` on `m6-b2-model-lifecycle-migration`. The exact-head workflow and source SHA are recorded on the draft PR.

## Lifecycle and API evidence

OpenAI lists `gpt-4.1-mini-2025-04-14` as deprecated, with shutdown on **January 14, 2027**. The notice is dated October 14, 2026 and names **`gpt-6-luna`** as the replacement. The shutdown precedes the January 20 internal target, the January 26 03:00 SAST official deadline and the February 17 judging horizon. Observed December 9, 2026. [OpenAI deprecations](https://developers.openai.com/api/docs/deprecations)

The legacy configuration uses the April 14, 2025 GPT-4.1 mini snapshot. Its Standard prices are $0.40 uncached input, $0.10 cached input and $1.60 output per million. [GPT-4.1 mini model](https://developers.openai.com/api/docs/models/gpt-4.1-mini)

| Field                                  | Initial discovery and artifact candidate                                                                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Provider ID and snapshot               | `gpt-6-luna`. The catalog lists only this identifier in its snapshot section. A dated snapshot is unavailable in the observed catalog.                                         |
| Lifecycle                              | Active in the catalog. The deprecation schedule lists no announced shutdown. Documented compatibility with the February 17 horizon is provisional.                             |
| Responses API and structured output    | Responses API, strict JSON Schema and streaming are supported. Handovr proposes a single non-streaming response.                                                               |
| Reasoning                              | `none`, `low`, `medium` (default), `high`, `xhigh`, `max`. Initial profiles set `none` explicitly.                                                                             |
| Verbosity                              | Responses `text.verbosity` documents `low`, `medium` (default), and `high`. Handovr leaves it unset and constrains the JSON using the existing strict schemas and task prompt. |
| Context and output                     | 1,050,000 context tokens and 128,000 output tokens at the provider. Handovr's limits are 2,200 discovery and at most 8,000 artifact output tokens.                             |
| Standard short-context USD per million | $0.10 uncached input, $0.01 cached input, $0.50 output.                                                                                                                        |
| Reasoning tokens                       | Included in output usage and the output ceiling. No separate charge is added to the output total.                                                                              |
| Account access                         | Pending for the Handovr project.                                                                                                                                               |

[Model catalog](https://developers.openai.com/api/docs/models) · [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Pricing](https://developers.openai.com/api/docs/pricing) · [GPT-6 migration guide](https://developers.openai.com/api/docs/guides/latest-model?model=gpt-6-astra#migration-quickstart) · [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) · [Structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs) · [Reasoning accounting](https://developers.openai.com/api/docs/guides/reasoning)

| Decision criterion              | GPT-6 Luna                                                                                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lifecycle                       | No announced conflict on the observation date. Recheck before selection and freeze.                                                               |
| Request compatibility           | Strict Responses requests, `reasoning.effort=none`, `store:false`, empty tools and existing schemas.                                              |
| Project access                  | Pending.                                                                                                                                          |
| Discovery latency               | Focused high-volume model and no requested reasoning make low latency plausible. Screening required.                                              |
| Discovery semantic quality      | Pending separately approved, human-adjudicated evidence.                                                                                          |
| Artifact suitability            | Shared candidate avoids a second integration. Faithfulness and completion within the worker budget remain pending.                                |
| Cost and operational complexity | $0.00210 conservative token estimate for the screening request before reserve. One documented provider ID, with an unresolved alias version risk. |
| Recommendation                  | Screen one Luna discovery request when authorized. Evaluate Luna artifact synthesis separately.                                                   |

GPT-6.1 Terra was considered for writing and reasoning quality. Its $1.00 uncached input, $0.05 cached input and $5.00 output prices per million create a tenfold uncached estimate for this comparison. Start with one shared candidate. Revisit a second model if semantic quality evidence warrants it. [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra)

## Implementation and historical compatibility

The Zod registry in `packages/contracts/src/openai-profiles.ts` stores each provider model's capabilities, lifecycle and prices once. Four workload IDs select explicit, versioned request settings. The legacy IDs are `openai-4.1-mini-discovery-v1` and `openai-4.1-mini-artifact-v1`. The evaluation IDs are `openai-6-luna-discovery-v1` and `openai-6-luna-artifact-v1`. Application profile versions describe Handovr's settings. Luna's provider alias has no documented dated snapshot, so provider-side changes remain a risk.

`OPENAI_DISCOVERY_PROFILE` and `OPENAI_ARTIFACT_PROFILE` configure the durable workloads independently. Missing selections use the corresponding legacy profile. M1's plain speech adapter still uses the legacy model through `OPENAI_MODEL` or its original implicit value. Explicit `OPENAI_MODEL` may accompany explicit legacy profiles. A replacement requires durable mode and an unset `OPENAI_MODEL`. Unknown IDs and wrong workload IDs are configuration errors. The release check reports availability, horizon conflict, lifecycle freshness and workload acceptance. Both workloads must pass. All M6-B2 profiles fail release readiness for the February 17 horizon.

Discovery preserves `business-process-analysis-v3`, 2,200 output tokens, the configured 6,500 ms staging/production cutoff, one invocation per eligible turn and the existing monotonic fence. Artifact synthesis preserves `knowledge-artifacts-v2`, at most 8,000 output tokens, a 95 s provider maximum, a 115 s worker maximum, a 15 s completion reserve, and a separately reserved 5 s function response window. The same authority admits invocations, validates structured proposals and publishes all six artifact kinds atomically. A settled operation recovers its decision across a profile change.

Responses must have completed status and exactly one final assistant output-text part. An allowlisted reasoning-capable model can place reasoning items alongside it. The parser discards reasoning payloads. Duplicate assistant messages, tool calls, refusals, incomplete responses and invalid proposals fail closed. HTTP response, body completion, provider completion, envelope validation and domain validation retain distinct meanings.

Usage uses the admitted model's frozen prices. Cached input is subtracted from total input before charging uncached input. Reasoning counts are a subset of output totals. Estimates use fractional micro-USD, matching the existing database and legacy cost arithmetic. Missing receipts remain unknown. A valid receipt on an invalid proposal is preserved. The existing SQL model ID field allows up to 120 characters. Discovery events and generation attempt trace JSON can carry optional allowlisted profile and token-subset fields. Historical rows remain readable at their recorded rates. No migration was required.

| Model-specific occurrence                             | Treatment                                                                                                                                                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Active runtime configuration and request construction | Voice settings and M1 model, durable discovery adapter and artifact generation settings in `app.ts`, artifact adapter, and shared Responses parser.                                                     |
| Usage accounting and trace                            | M1 socket talks to the legacy adapter. Discovery graph, telemetry, generation worker and attempt trace store bounded counts and estimates. Studio reads these traces and renders recorded costs in USD. |
| Persistence constraint                                | The existing discovery model ID, optional event metadata and artifact attempt trace accept the new IDs and metadata. Historical migrations retain their original definitions.                           |
| Tests and evaluation expectations                     | Existing pinned-model assertions and historical scenarios remain. Separate synthetic Luna fixtures exercise compatible requests, reasoning envelopes and lookups across profile changes.                |
| Deployment configuration                              | Environment example and release runbooks describe explicit selection. Both packaging variants retain their route inventories and voice-only limits.                                                     |
| Documentation and historical evidence                 | Earlier incident, controlled diagnostic and acceptance reports retain their original model identities and measurements.                                                                                 |

## Deterministic verification

The local suite passed 633 repository tests, including 26 additions and 180 disposable PostgreSQL integration cases, with zero skips. Four Chromium scenarios passed. The historical 24 discovery cases, three positive artifact cases and eight adverse artifact cases passed. The scripted simulation committed eight scoped claims with three scripted invocations. The offline envelope reported 7,849 legacy bytes and 7,866 Luna bytes, with a 2,492-byte prompt, 4,025-byte schema, 2,200-token output ceiling and zero provider submissions for each.

Frozen install, formatting, lint, typecheck and build passed. Credential-free loopback startup, Studio anti-framing and both package variants passed. Local packaged runs verified legacy and candidate workloads using separate disposable databases and intercepted Responses transport, including authenticated worker dispatch and all six artifacts. The CI workflow repeats these checks. Final commit identity and CI status are recorded on the draft PR.

## Evaluation boundaries and remaining gates

The accepted standalone LA01 response took 15,028.007 ms, of which 14,991.822 ms elapsed before headers. It recorded HTTP 200 and a schema-valid proposal with 1,220 input and 509 output tokens. The 7,849-byte request used one adapter entry and no retries, with a $0.0013024 estimate. The 99.76% interval before headers includes unknown contributions from transport, admission, processing and buffering. M6-LIVE-001's 6,503.3 ms timeout still has no upstream cause or usage receipt. [LA01 evidence](M6-B-LA01-openai-discovery-diagnostic.md) · [Incident evidence](M6-B-discovery-timeout-investigation.md)

The [model evaluation runbook](../runbooks/m6-model-profile-evaluation.md) records the screening envelope, cost planning, adjudication and evaluation limits. Owner approval, project access, fresh expenditure reconciliation, separate discovery and artifact selections, deployed integrated call acceptance and the remaining release gates are pending. M6-B2 used zero paid inference and zero telephone calls.

## M6-B2-LA01 screening

The controlled Luna request returned an exact model ID, a valid usage receipt and a valid strict-schema proposal. It completed in 11.768 seconds, beyond the 6.5-second production discovery reference. Pricing attribution remained unresolved. The candidate remains evaluation-only. [Screening evidence](M6-B2-LA01-luna-discovery-screening.md)
