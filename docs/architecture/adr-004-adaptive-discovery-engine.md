# ADR 004 — Adaptive discovery engine

Status: M2 source candidate

## Decision

Use one compiled LangGraph.js state graph for each admitted completed SME turn. Keep the graph downstream of evidence admission. The graph loads the scoped state from a repository, invokes one structured analysis model, prepares the established opaque application command, waits for the repository to attest to the commit, and then selects speech or closure.

The model only proposes changes using the shared Zod `AnalyzeTurnResult` contract. Handovr assigns identifiers, revision, scope, evidence eligibility, draft review status, coverage, and lifecycle actions. The application carries uncertainty and conflicting accounts forward for human review.

The context and model call are bounded. Recovery has a deterministic response and a consecutive-failure limit. The graph has no tools, parallel branches, checkpoints, or persistent memory. Handovr emits redacted execution observations through a caller-supplied callback. LangGraph's required LangChain dependency tree includes LangSmith transitively. Handovr has no direct LangSmith dependency, client, exporter or account requirement. The executor rejects the dependency's tracing and verbose diagnostic flags when set to `true`.

## Dependencies

| Dependency             | Pin       | Use                                                      |
| ---------------------- | --------- | -------------------------------------------------------- |
| `@langchain/langgraph` | `1.7.7`   | Compiled TypeScript graph                                |
| `@langchain/core`      | `1.5.3`   | Required LangGraph peer                                  |
| `zod`                  | `3.25.76` | Shared contracts and compatible LangGraph peer           |
| `zod-to-json-schema`   | `3.25.2`  | OpenAI strict wire schema from the accepted Zod contract |
| `tsx`                  | `4.19.3`  | Local synthetic evaluation CLI                           |

LangGraph's Graph API documents typed annotations, state schemas, reducer behavior, conditional edges, compilation and asynchronous invocation. The graph uses last-value channels because it has one writer at each step. A graph-level abort can stop reporting before a pending persistence operation answers. M2 propagates an abort signal into model and repository operations, and waits for the repository's commit decision. The checkpoint interfaces remain available for later design work. [Graph API](https://docs.langchain.com/oss/javascript/langgraph/graph-api) · [Typed cancellation config](https://reference.langchain.com/javascript/langchain-langgraph/index/LangGraphRunnableConfig) · [Persistence](https://docs.langchain.com/oss/javascript/langgraph/persistence)

The existing economical `gpt-4.1-mini-2025-04-14` snapshot supports Responses Structured Outputs. OpenAI lists the snapshot as deprecated. M2 retains it for provider compatibility and keeps the adapter's model selection explicit. The JSON Schema conversion makes optional strings nullable at the wire boundary. After parsing, the adapter restores omitted optionals and applies the original strict Zod contract, including constraints outside JSON Schema. [OpenAI model compatibility](https://developers.openai.com/api/docs/models/gpt-4.1-mini) · [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses)

## M2-R01 amendment

The same graph now places explicit caller intent ahead of budget and coverage. Prompt v2 adds a narrow, turn-bound interpretation of caller intent and delivery-qualified preceding questions. Deterministic policy controls the objective, attempt budget, speech and completeness assessment. The simulated repository retains a typed closure assessment separately from the interview lifecycle. The existing opaque turn command and default M1 entry point remain in use. [M2-R01 remediation report](../acceptance/M2-R01-adaptive-questioning-completion-reliability.md)

## M2-R02 amendment

The graph runs recognised caller control before model gating. An unfamiliar but supported caller expression may trigger one clarification. Pending delivery informs context and supports a narrow verbatim dependency label. Consequential changes require adequately qualified SME evidence before the existing opaque command. [M2-R02 decisions](../acceptance/M2-R02-caller-intent-evidence-qualification.md)

## Consequences

The standalone API and web app keep the accepted M1 production path. The local discovery integration requires an explicitly injected handler in a non-production app. The simulated adapter is an in-process test adapter with scoped snapshots and atomic commits. M3 owns durable implementation of the same authority and idempotency semantics. See [runtime architecture](m2-discovery-runtime.md) and the [sequencing amendment](../../specs/04-implementation-roadmap.md#owner-approved-sequencing-amendment--2026-12-08-sast).
