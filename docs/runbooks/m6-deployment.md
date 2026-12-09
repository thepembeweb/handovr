# M6 staging deployment and rollback

```mermaid
flowchart LR
  C[Authorized caller] <--> T[Twilio Conversation Relay]
  T <--> V[Vercel signed HTTP and WSS]
  S[React Studio] <--> V
  V <--> N[(Isolated Neon PostgreSQL)]
  V <--> M[OpenAI discovery]
  W[Vercel worker] <--> N
  W <--> O[OpenAI synthesis]
```

1. Use the fresh `handovr-m6-staging` project and `staging` branch in AWS us-east-1. Verify the isolated `handovr` database, Vercel Pro team spend limits and intended preview origin. Keep the retained M1 database out of the migration target. The staging connection credentials must be set securely in the operator environment.
2. Set the pooled runtime URL and direct migration URL with certificate-verified TLS. Run the [migration procedure](m3-migrations.md) through 007. Verify fresh, upgrade, replay, rollback and concurrent attempts. Test runtime and Studio provisioning privileges separately.
3. Provision Studio against staging using `pnpm --filter @handovr/api studio:provision` with operator environment credentials. Configure durable discovery and generation, `PUBLIC_BASE_URL`, `STUDIO_ORIGIN`, and sensitive runtime environment values. Keep direct migration and provisioning credentials in the operator environment.
4. Build with `pnpm build` and `pnpm --filter @handovr/api voice:vercel`. Record deployment identity, SHA, region, protection and actual Function maximum. Verify signed HTTP and WSS, cookie and deep-link behavior, cold starts and graceful shutdown. Set effective interview duration using the verified maximum and the accepted connection and shutdown reserves.
5. Measure database checkout, queries and transactions, lock and pool waits, and backend region latency. Compare Neon capacity with Vercel concurrency and the per-instance pool size.

## Dispatch

```mermaid
flowchart LR
  C[Committed interview closure] --> J[(Pending generation job)]
  O[Authorized operator] --> W[Bearer-protected POST]
  W --> J
  J --> L[Bounded lease and authorized source]
  L --> B[Validated batch]
  B --> P[(Fenced publication)]
  P --> R[Reconcile uncertain result]
```

Close all Studio sessions. Send the empty-body POST to `/api/internal/artifact-dispatch` with the configured bearer. Confirm durable admission, six artifact writes, committed job and scoped source evidence through SQL. Check rejected credentials, retry safety, lease expiry and uncertain completion using synthetic state. Use a bounded operator invocation or approved equivalent that supports POST.

## Rollback

Record the old and new URL, callback methods, deployment IDs and recovery target privately. Verify signed callback behavior and the old route's health. Obtain explicit owner approval before changing the Twilio number route. If needed, restore the saved inbound and status targets, then verify callbacks and service recovery. Obtain a reviewed backup, verified restore and explicit authorization for production migrations. [Existing route evidence](../acceptance/M1-LA-R01-final-live-acceptance.md)
