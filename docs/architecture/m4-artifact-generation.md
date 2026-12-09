# M4 artifact generation

The worker consumes `PostgresGenerationJobs.loadInput`. M3 qualification supplies completed consented SME turns, eligible claims, historical dependencies, gaps and contradictions. The input includes the project objective, historical assessment and source revisions. Limits reject an oversized required context as a whole. Uncited eligible turns appear in the transcript, and only cited eligible evidence enters synthesis. Historical classifications enter synthesis. The deterministic gap report retains historical statements.

```mermaid
flowchart LR
  S[Sealed evidence sequence] --> T[Eligible SME turns]
  T --> C[Eligible claim revisions]
  T --> A[Verbatim transcript]
  C --> P[Synthesis input]
  H[Historical review and discovery] --> G[Qualified gaps and contradictions]
  G --> P
  G --> R[Deterministic gap report]
```

| Canonical kind         | Output                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `knowledge_document`   | Typed evidence-linked blocks with derived Markdown                                   |
| `business_rules`       | Descriptive conditions, obligations, exceptions and quantities                       |
| `process_workflow`     | Typed activities, qualified transitions and unknown branches                         |
| `knowledge_graph`      | Typed entities and relations with scoped references                                  |
| `knowledge_gap_report` | Current limitations, follow-up questions and qualified resolutions and disagreements |
| `interview_summary`    | Exact eligible SME text ordered by sequence                                          |

The dedicated artifact port accepts bounded serialized context and a cancellation signal. M0's generic method lacks qualified source authority and invocation accounting. The adapter pins `gpt-4.1-mini-2025-04-14` and `knowledge-artifacts-v2`. One Responses call requests an object with four required proposals. The transport validates nullable fields at their declared paths and converts null to canonical omission. Requests use `store: false` and an empty tool list. [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

## Studio handoff

```mermaid
flowchart LR
  J[Scoped job and attempt trace] --> S[Future Studio]
  V[Artifact history and source revisions] --> S
  E[Claim revisions and transcript turns] --> S
  R[Regeneration requirements] --> S
  S --> A[Trusted manager action]
  A --> J
```

`PostgresArtifacts.history` returns up to 20 versions per kind, newest first, with a version cursor. `find` retrieves a scoped artifact ID. Review state, staleness, generation time and readiness live in the canonical payload. `claimDependencies` identifies claim revisions. `claimEvidence` preserves review state at generation and links to verbatim turn IDs. Use `generation.source.jobId` to match a transcript to the publication batch. Review audit rows preserve earlier claim payloads. `readExecution` exposes scoped job and trace metadata. `listRegenerationRequirements` exposes current and historical requirements. An unknown workflow link is rendered without direction. Inferred or disputed relationships carry qualified support, and rule text preserves conditions, authorities and exceptions. The execution read can show a verified commit, an unresolved acknowledgement or admitted invocation with unknown usage. Studio is responsible for trusted authentication and the evidence, review, stale status, regeneration and history UI.
