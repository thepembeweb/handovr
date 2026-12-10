# Handovr architecture

Twilio Conversation Relay delivers signed voice events to Fastify. The application binds admission to an expiring project and interview invitation and records consent before starting discovery. The LangGraph runtime sends scoped, eligible interview turns to a structured model adapter. The PostgreSQL repository validates authority, evidence and revision again in the write transaction. It maintains conversation state, eligibility, coverage, contradictions, and durable generation jobs across invocations. Caller stop takes precedence and preserves committed evidence and a deterministic assessment when eligible.

A bounded, authenticated dispatcher owns generation through a database lease. Scope, eligible evidence, claim revision, and job authority are checked before publication. React Studio exposes review, evidence navigation and explicit regeneration, with prior revisions retained.

| Artifact                                    | Source                                                           |
| ------------------------------------------- | ---------------------------------------------------------------- |
| Knowledge document                          | Validated synthesis of eligible claims                           |
| Business rules                              | Validated synthesis with source-linked conditions and exceptions |
| Process workflow                            | Validated synthesis of supported steps and branches              |
| Knowledge graph                             | Validated synthesis of supported entities and relations          |
| Knowledge gap report                        | Deterministically assembled from scoped gap state                |
| Interview summary, including the transcript | Deterministically assembled from eligible interview evidence     |

The standard local package includes Studio, application functions, protected dispatch, and signed voice ingress. The voice-only package isolates the six voice endpoints. PostgreSQL holds authoritative state. Local tests use scripted provider transports and disposable PostgreSQL. Synthetic staging admission and consent checks, live acceptance and human model assessment have distinct evidence requirements. See the [local setup and release status](../../README.md).
