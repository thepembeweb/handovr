# M4 knowledge artifact generation

The accepted M3 baseline is `fd02fa8bcab77750876bf5843c84d3f2b373efb9`, with implementation head `1e00aa5321bcfe3507378109e88879b81661d699`. The baseline local run passed 446 tests including 124 PostgreSQL integrations, scripted discovery and both packaged smoke modes. [Accepted PR #6](https://github.com/thepembeweb/handovr/pull/6) · [Post-merge CI](https://github.com/thepembeweb/handovr/actions/runs/48265003698)

The independent review remediation is recorded separately. [M4-R01 artifact faithfulness and publication integrity](M4-R01-artifact-faithfulness-publication-integrity.md)

## Local candidate results

The full suite passed 479 tests, including 135 integrations against disposable PostgreSQL 17. All 446 baseline tests were preserved and 33 tests were added. There were zero skips. Migration 006 passed fresh setup, upgrades from 001, 002 and 005, concurrent application and replay, rollback, preservation and scoped deletion checks. Frozen installation, formatting, lint, type checking, build and both packaged smokes passed, including actual protected dispatch against local PostgreSQL.

All 24 historical discovery scenarios and all three scripted artifact scenarios passed. The artifact evaluator observed 18 of 18 required outputs, 22 of 22 valid provenance links, 31 of 31 supported factual units, two qualified unknown units and three qualified inferred units. The semantic overclaim, historical dependency and quantity controls all detected their targeted failures. Scripted provider expenditure was zero.

## Scripted examples

- The document links “Finance checks SAP for duplicate suppliers” to `claim:fixture-3` and its canonical SME turn.
- Emergency supplier activation requires both Finance and Procurement approval. The 30-day expiry remains qualified because a historical 60-day account is unresolved.
- The workflow retains duplicate checks and banking verification with unknown order. The graph records Finance as a role performing duplicate checks, which use SAP.
- The critical gap asks “Who checks when emergency approval expires?” The report preserves the rejected historical account and the incomplete assessment at 95% historical coverage.
- Regeneration produces a version 2 draft carrying the approved claim revision while retaining version 1 and its earlier draft evidence.

## Outstanding live acceptance

M1-LA-001 overlapping Relay corroboration, M1-LA-002 caller-perceived latency and M1-LA-004 silence closure and evidence preservation remain open. The existing M1-LA-003 billing exception and M1-LA-005 routing disposition apply. Real-model M2 discovery quality, human evidence adjudication, integrated durable live calling and live M4 generation quality and latency are pending. Studio must implement authenticated artifact inspection, review and history. Integrated release remains gated on live acceptance and M6. [Artifact evaluation](../runbooks/m4-artifact-evaluation.md)
