# Handovr discovery evaluations

Run `pnpm --silent discovery:evaluate` to score eight primary scripted cases, seven remediation cases and two transfer cases. Run `pnpm --silent discovery:simulate` for the full supplier interview and committed synthetic state.

The [historical gold](fixtures/eight-scenarios.json) and the [M2-R01 annotations](fixtures/m2-r01.json) are independent of the scripted proposal fixture. The remediation group adds checks for question targets, attempt counts, observed model invocations and discovery completeness. See the [evaluation runbook](../docs/runbooks/m2-discovery-evaluations.md) for the annotation format, metrics and real-model acceptance gate.
