# M1 Neon setup

Select an isolated Neon development branch or create a dedicated development project within the approved plan. Use synthetic data and keep it independent of existing production data. Confirm the region, choose the closest supported Vercel execution region, and then measure latency.

In the Neon Connect dialog obtain two TLS connection strings for the isolated database. Set `DATABASE_URL` to the pooled `-pooler` host and `DATABASE_URL_UNPOOLED` to the direct host. Set `sslmode=verify-full` and keep both strings in the approved secret store. The deployed API needs the pooled value. The operator keeps the direct value locally for migrations. Use a database role scoped to M1 and grant runtime reads, inserts, and updates on its tables. The interactive synthetic interview command additionally uses deletes to discard provisional rows on a selector collision.

From the repository root, populate the ignored `.env` locally or export the corresponding variables in your shell. Run:

```powershell
pnpm --filter @handovr/api voice:operator migrate
pnpm --filter @handovr/api voice:operator invite
pnpm --filter @handovr/api voice:operator enqueue
```

The migration runner applies versions 001 and 002 in order under one advisory lock, including when it upgrades an existing M1 database. Apply the migration before deploying M1-R01. Use new invites for calls that had accepted consent before the upgrade and had yet to start a Relay session. The invite command requires an interactive terminal and displays the invitation code once for delivery to the test caller. Use it from a private console. Avoid screen captures, terminal transcripts and copying the code into logs. Defaults are 30 minutes and five attempts. Use the invitation verifier secret assigned to the deployment so it can verify the locally generated invite. Use a separate random secret for dispatch.

- [Neon connection pooling and direct connections](https://neon.com/docs/connect/connection-pooling)
- [Neon MCP setup](https://neon.com/docs/ai/neon-mcp-server)
