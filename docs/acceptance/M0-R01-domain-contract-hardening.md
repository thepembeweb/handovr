# M0-R01 domain contract hardening

## Baselines

- Reviewed PR head: `643eb87cf3e222a67bd55fdd22aaf07bf013313c`.
- Effective remediation baseline: `643eb87cf3e222a67bd55fdd22aaf07bf013313c`.
- Planning baseline: `e8e2fe4461f9139fdbabab43f520f8ba391e72c4`.
- No intervening commits were present when the branch was fetched.

## Traceability

This table records the original M0-R01 assessment, including the then-open
M0-007. The subsequent
[M0-R02 report](M0-R02-authoritative-boundary-artifact-admission.md) records
the follow-up and its current review status; it does not erase this history.

| Finding | Resolution                                                                                                   | Source files                                                                                                                   | Regression tests                                                                                                          | Status                                                                                  |
| ------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| M0-001  | Missing dimensions count as unexplored; frozen canonical profile                                             | `packages/discovery/src/coverage.ts`, `profile.ts`                                                                             | `packages/discovery/tests/discovery.test.ts`: business process coverage                                                   | Implemented; final CI pending                                                           |
| M0-002  | Completed SME turns only, scoped and unambiguous                                                             | `packages/discovery/src/evidence.ts`, `packages/contracts/src/conversation.ts`                                                 | `packages/discovery/tests/discovery.test.ts`: SME evidence                                                                | Implemented; contextual interpretation remains semantic                                 |
| M0-003  | Artifact dependencies, nested declarations and report references checked against scoped records              | `packages/contracts/src/artifacts.ts`, `packages/discovery/src/evidence.ts`                                                    | `packages/discovery/tests/artifacts.test.ts`: artifact structure and scope                                                | Implemented; final CI pending                                                           |
| M0-004  | Strict proposal-only model schemas reject server authority                                                   | `packages/contracts/src/model.ts`                                                                                              | `packages/contracts/tests/contracts.test.ts`: model authority boundary                                                    | Implemented; final CI pending                                                           |
| M0-005  | Coverage validates source eligibility and N/A reason before arithmetic                                       | `packages/discovery/src/coverage.ts`, `evidence.ts`                                                                            | `packages/discovery/tests/discovery.test.ts`: business process coverage                                                   | Implemented; final CI pending                                                           |
| M0-006  | Supported artifact elements, dependency consistency and graph structure checked                              | `packages/contracts/src/artifacts.ts`                                                                                          | `packages/discovery/tests/artifacts.test.ts`: artifact structure and scope                                                | Implemented; semantic support requires review                                           |
| M0-007  | Typed repository/provider interfaces and operation DTOs                                                      | `packages/discovery/src/ports.ts`, `packages/persistence/src/index.ts`, `packages/contracts/src/operations.ts`                 | `packages/contracts/tests/operations.test.ts`, `packages/persistence/tests/ports.ts`                                      | Open: parsed turn changes do not yet carry evidence-validation proof before application |
| M0-008  | Source claim revision snapshots, independent from artifact version; edits return claims to draft             | `packages/contracts/src/artifacts.ts`, `packages/discovery/src/evidence.ts`, `packages/discovery/src/review.ts`                | `packages/discovery/tests/artifacts.test.ts`: claim revision snapshots; `discovery.test.ts`: review status                | Implemented; final CI pending                                                           |
| M0-009  | Central environment schema, interview consent and scope checks, conservative transitions and callback policy | `apps/api/src/config.ts`, `apps/api/src/app.ts`, `packages/contracts/src/interviews.ts`, `packages/discovery/src/lifecycle.ts` | `apps/api/tests/app.test.ts`, `packages/contracts/tests/interviews.test.ts`, `packages/discovery/tests/discovery.test.ts` | Implemented; final CI pending                                                           |

## Public contract changes and compatibility

Coverage now requires project/interview scope, assessments and source turns.
An absent assessment contributes zero against the full applicable profile.
Model proposal DTOs no longer expose persisted status, ownership or revision;
temporary `proposal:` references are local to one response and must be resolved
only after validation. Conversational confirmation is not human approval.
Artifact content is represented as supported sections/elements and revision
snapshots; individual unrefined artifact schemas are no longer public.
M1/M3 consumers must adapt to these breaking changes and perform runtime
validation before authoritative application.

The supplier fixture now includes scoped consent, a complete source transcript,
separate contradictory duration claims and a supported artifact; expense
approval and incident management examples remain small synthetic examples.
Structural validation does not establish semantic truth. A short confirmation
turn needs its preceding conversational context for interpretation.

## Architecture and limitations

The PostgreSQL ADR remains proposed. See
[persistence](../architecture/postgresql-persistence.md) and
[lifecycle](../architecture/interview-lifecycle.md) for transaction boundaries
and conservative lifecycle assumptions. M0 does not implement database
transactions, durable callback deduplication, authentication, jobs, or live
provider integrations. Other evaluation scenarios remain incompletely annotated;
no model-quality target is claimed.

## Validation and review readiness

The baseline had 35 tests; the local run passed 87 tests across eight test files
(34 contracts, 37 discovery, 12 API, three web and one fixture). Frozen
installation, formatting, lint, typechecking, tests and builds passed locally.
The API health and information endpoints responded without provider
credentials. A targeted pattern scan found no credential-shaped matches in
application, package, documentation or evaluation sources; this is not a
comprehensive secret audit.

GitHub Actions for the final head is pending. Independent acceptance has not
been performed. **Re-review is blocked** until the open finding and final
exact-head CI gate are addressed.
