# M0-R02 authoritative boundary and artifact admission

Independent re-review subsequently identified M0-R02-012: the turn
application boundary did not enforce interview consent or lifecycle.
[M0-R03](M0-R03-consent-lifecycle-enforcement.md) records the follow-up;
this historical report does not imply the M0-R02 candidate was accepted.

## Baseline

- Reviewed and effective remediation baseline: `6ab98839964ca0016df668da4a4f0961fa458ff1`.
- Planning baseline: `e8e2fe4461f9139fdbabab43f520f8ba391e72c4`.
- The fetched PR branch had no intervening commits.
- Independent acceptance has not been performed.

## Finding traceability

| Finding    | Resolution                                                                                                                  | Source files                                             | Regression tests                                                                                                           | Status                                  |
| ---------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| M0-007     | Scoped deterministic preparation issues a runtime-checked command; future persistence must recheck preconditions atomically | `packages/discovery/src/turn-application.ts`, `ports.ts` | `packages/discovery/tests/turn-application.test.ts`: authoritative turn application; `packages/persistence/tests/ports.ts` | Implemented; independent review pending |
| M0-R01-010 | New admission checks current revisions and eligibility; historical inspection preserves snapshots                           | `packages/discovery/src/evidence.ts`                     | `packages/discovery/tests/artifacts.test.ts`: new artifact admission and claim revision snapshots                          | Implemented; independent review pending |
| M0-R01-011 | Shared proposal and persisted artifact structural refinement                                                                | `packages/contracts/src/artifacts.ts`                    | `packages/contracts/tests/artifact-proposals.test.ts`: artifact proposal structure                                         | Implemented; independent review pending |

## Authority and public contracts

The flow and M3 transaction obligations are documented in
[PostgreSQL persistence](../architecture/postgresql-persistence.md). The
discovery package exports `prepareValidatedTurnChanges`,
`readValidatedTurnApplication`, `validateTurnApplicationPreconditions`,
`validateArtifactAdmission` and `inspectHistoricalArtifact`. The claim
repository accepts the issued command rather than a parsed operation DTO.
Proposal references are local to one response; generated identifiers,
revision zero, initial lifecycle states and timestamps are application-owned.
Confirmation proposals are returned as uncommitted observations and cannot
grant human approval. A supplied old coverage score is replaced with the
canonical deterministic calculation. Commands do not survive serialization
as trusted objects.

Artifact shape and shared structural checks run on model proposals and
persisted artifacts. Persisted artifacts additionally require consistent
claim-revision snapshots. Admission checks current scoped claim evidence,
revision and eligibility, while historical inspection reports stale or
unavailable dependencies without changing snapshots or claiming old content
is present. Proposal node and edge identifiers are local structural references,
not authority to assign an artifact ID, version or review state.

## Files and tests

The implementation changes `packages/contracts/src/artifacts.ts`,
`packages/discovery/src/evidence.ts`, `turn-application.ts`, `ports.ts` and
`index.ts`. Tests cover shared proposal structure, current admission and
historical inspection, turn preparation, command forgery and stale
preconditions. `packages/fixtures/tests/fixtures.test.ts` exercises both
boundaries with synthetic supplier data, and
`packages/persistence/tests/ports.ts` checks the compile-time boundary.

## Handoff and limitations

M1 must supply persisted completed SME turns and trustworthy scope. M3 must
implement atomic transaction checks, durable idempotency, immutable evidence
and uniqueness; the pure preflight is not a database transaction. M4 must
prepare application-owned artifact metadata and revalidate admission within
the persistence transaction. No provider, model invocation, database adapter,
artifact generation or semantic verification is implemented here. Evidence
eligibility and structural reference checks do not prove semantic truth.

## Validation

The M0-R01 baseline recorded 87 tests. The local M0-R02 run passed 136 tests
(49 additional cases): 57 contracts, 63 discovery, 12 API, three web and one
fixture. Frozen installation, formatting, lint, typechecking, tests and builds
passed. The built API health and info endpoints responded with provider
credentials unset. The workspace dependency list contains no package cycles.
A targeted credential-pattern scan found no matches; it is not a comprehensive
secret audit. Exact-head CI is pending until the final commit is pushed and
its run is observed on the existing PR. No live-provider acceptance or model
evaluation is claimed.
