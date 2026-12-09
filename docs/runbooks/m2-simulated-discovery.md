# Run an M2 simulated interview

Use Node 22 and pnpm 10.28.1 from the repository root.

```powershell
pnpm install --frozen-lockfile
pnpm --silent discovery:simulate
```

The command runs the generic discovery graph on a synthetic supplier-onboarding interview. Scripted analysis produces proposals, and the graph and repository perform the same validation and application steps exercised by the tests. It prints the completed answers, stable turn references, next questions, extracted drafts, gaps, potential contradictions, dimension coverage and closure as JSON.

The expected path moves from 0% to 55% after the standard process and 95% after the emergency instructions. The second answer supports dual Finance and Procurement approval for emergency activation and a 30-day expiry. It leaves expiry monitoring ownership open. A later reference to an older 60-day instruction creates a potential contradiction. The final explicit stop selects closure while both unresolved items remain visible.

The closure includes a typed reason and an independent completion disposition. The supplier example ends at the caller's request with unresolved ownership and a potential contradiction. The [M2-R01 evaluation](m2-discovery-evaluations.md) also exercises exhausted attempts at 85% coverage.

The [M2-R02 examples](../acceptance/M2-R02-caller-intent-evidence-qualification.md) show deterministic caller clarification at zero requests, qualified deadline closure, and how pending questions affect contextual evidence.

The command uses an isolated in-process store and a scripted transport. It requires no telephone, OpenAI credentials, database, or deployment.

The local voice integration tests use verified Relay-shaped messages against an actual localhost WebSocket and the existing M1 PostgreSQL evidence store. Follow the [disposable database setup](m1-local-voice-testing.md) and run this focused subset.

```powershell
pnpm --filter @handovr/api exec vitest run tests/voice-postgres.integration.test.ts -t 'runs discovery only|shutdown drain separate|deadline controlling'
```

The test-only lookup reads the committed final turn before handing it to the simulated discovery store. The default application continues to use the M1 model. The injected simulation exercises protected admission, interruption, withdrawal, shutdown and deadline behavior locally.
