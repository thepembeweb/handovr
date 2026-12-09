# M4 local artifact generation

Use the disposable PostgreSQL procedure and apply migration 006 with `voice:operator migrate`. The packaged durable smoke enables generation against a local database and intercepts Responses requests. Run the ordinary packaged smoke and the `M3_PACKAGED_DATABASE_URL` mode. [Disposable PostgreSQL and packaged smoke](m3-local-postgresql.md)

`POST /api/internal/artifact-dispatch` requires the existing bearer secret and an empty request. It processes at most one available job and responds with no-store headers. It uses durable mode and is off by default. Scheduling is external to the endpoint.

| Resource            | Limit                                                                                                                                     |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Synthesized context | 96,000 UTF-8 bytes, 100 claims, 100 historical dependencies, 100 gaps and 50 contradictions                                               |
| Canonical evidence  | 256 turns and 12,000 bytes per turn                                                                                                       |
| Structured output   | 8,000 model output tokens, 160,000 response bytes, 256,000 bytes per artifact                                                             |
| Graphs              | 64 nodes and 96 edges per graph, 32 unknown workflow branches                                                                             |
| Runtime             | 115-second worker deadline, 95-second provider cap, 15-second completion reserve, 120-second lease and 5-second platform response reserve |
| Attempts            | One invocation per attempt, three attempts per job, at most one same-batch completion replay                                              |

`ARTIFACT_MODEL_TIMEOUT_MS` can shorten the provider window. `ARTIFACT_MAX_INPUT_BYTES`, `ARTIFACT_MAX_OUTPUT_TOKENS` and `ARTIFACT_MAX_RUNTIME_MS` can lower their defaults. Context item limits are explicit in the bounded builder. Oversized required context fails as `context_limit`. Each database operation has a 2.5-second maximum and inherits the remaining absolute budget. A configured provider window and completion reserve must fit the configured total. The worker requires useful remaining time before provider admission, publication and replay. Attempt observations run within a 250 ms supplementary window after settlement.

Dispatch uses M3 source reads and scoped writes to generation jobs, attempts, artifacts and claim links. Manager authorization also records the actor and updates the requirement. Runtime needs no DDL or migration-ledger writes. Read the scoped execution trace for publication state, observed invocation entry, duration and usage. Token-cost estimates apply to reported usage. [M3 privilege model](m3-migrations.md) · [GPT-4.1 mini pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini)
