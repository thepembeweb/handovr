# M3 migrations

Use PostgreSQL 17 for the validated runtime and server-side total transaction timeout. The existing runner applies migrations 001 through 005 inside the advisory-lock transaction. The `migrateVoice` helper remains available for legacy test fixtures limited to migration 002. The `voice:operator migrate` command applies the full schema to a fresh database and to a database at 001, 002 or the reviewed 004 candidate. Migration 005 preserves original job and lease history while repairing eligible stranded initial jobs. Historical controls and trace rows keep absent decision or metadata fields.

Set `DATABASE_URL_UNPOOLED` to the direct operator connection and `DATABASE_URL` to the pooled runtime connection. Production uses verified TLS and scoped roles. Use separate credentials for migrations and runtime and keep the direct credential out of the deployment.

```powershell
pnpm --filter @handovr/api voice:operator migrate
```

```sql
SELECT version FROM handovr_m1.migrations ORDER BY version;
SELECT to_regclass('handovr_m1.discovery_operations'),
       to_regclass('handovr_m1.generation_jobs'),
       to_regclass('handovr_m1.generation_requirements');
SELECT count(*) FROM handovr_m1.interviews WHERE discovery_enabled;
```

The operator owns `handovr_m1` schema DDL and writes the migration ledger. After migration, grant the runtime role `USAGE` on `handovr_m1` and `SELECT` on `handovr_m1.migrations` for the startup check. The live runtime requires read and write grants for voice state, scoped turn data, discovery, questions, telemetry and handoff rows. Grant `SELECT` on the security-invoker `generation_sources` view and the source tables it reads. Handoff and review use scoped writes on `generation_jobs` and `generation_requirements`. Trace writing uses inserts on `discovery_events` and usage updates on `discovery_usage`. Grant `DELETE` on `gap_claims` and `discovery_assessment_evidence` for transactional relationship replacement. The interactive invite role additionally needs `DELETE` on `participants` and `projects` to discard a provisional selector collision. Grant result, review and deletion privileges only to the services or operators using those boundaries. Do not grant DDL, ownership, migration-ledger writes or privileges on unrelated schemas. Keep the `jobs` fixture grants for the existing dispatch route.

Before using a future isolated deployment, verify fresh and upgrade paths with synthetic evidence, record the exact application and migration SHAs, verify grants, and test restore or forward recovery. Confirm authorization for the intended database and rollout. A failed migration transaction rolls back its DDL and ledger entries. Diagnose the conflict and retry with the operator role. After commit, restore into an isolated database for verification or apply a reviewed forward fix. Keep migrations 001 and 002 immutable and retain the historical evidence and withdrawal record across upgrades.
