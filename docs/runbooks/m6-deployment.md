# M6 staging deployment and rollback

Record the durable discovery and artifact profiles and run the release lifecycle check during preparation. Unset profile selectors retain legacy behavior. Production voice rejects evaluation-only profiles during startup. Qualifying a replacement requires separate owner authorization and independent acceptance before it can be selected for release. Existing M1 configuration continues to use the legacy pinned model. [Model-profile evaluation](m6-model-profile-evaluation.md)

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

## Staging-only Twilio ingress

The dedicated voice hostname is `handovr-m6-voice-preview.vercel.app`. It targets voice-only Preview `dpl_7PcXsQx7rkJh4UJwJ1GdaLBUNhBW` from `m6-integrated-qa-submission` at `5c4838d085242e956a65d7e59f2c8a34c3fc5148`. Studio stays on its protected `handovr-m6-staging-preview.vercel.app` alias and deployment `dpl_HXWxptkUdzxU1pCETzZpNcAoUSy5`.

| Public method | Exact path             | Purpose                                              |
| ------------- | ---------------------- | ---------------------------------------------------- |
| POST          | `/api/voice/inbound`   | Initial signed webhook and invitation prompt.        |
| POST          | `/api/voice/admission` | Signed invitation submission with its callback step. |
| POST          | `/api/voice/consent`   | Signed consent decision with its callback step.      |
| POST          | `/api/voice/status`    | Signed call status.                                  |
| POST          | `/api/voice/end`       | Signed Relay end callback.                           |
| WebSocket GET | `/api/voice/stream`    | Signed upgrade and persisted session binding.        |

Produce the pinned Vercel build with the standard package command. Assemble a separate Build Output v3 directory using only `functions/api/voice/{inbound,admission,consent,status,end,stream}.func` from that output. In `config.json`, allow POST on the five exact HTTP paths and GET on the exact stream path, then return HTTP 404 for the remaining routes. Copy no Studio or static output and no worker functions. Use the dedicated HTTPS hostname as the voice deployment's `PUBLIC_BASE_URL` and set `STUDIO_ENABLED=false` only for that deployment. Reuse the M6 branch-scoped runtime configuration and the exact bundled signature, invitation, consent and execution rules. The voice function limits are 15 seconds for HTTP and 300 seconds for the stream. The controlled-run package requires `VOICE_MAX_MODEL_REQUESTS=5` and `DEPLOYMENT_SESSION_MAX_SECONDS=160` at startup, and leaves the compiled application logic intact.

Deploy to Preview with deployment protection active. Assign only the dedicated voice hostname to the voice package. Use authorized Vercel test access to verify signed HTTP and WebSocket handling, reject unsigned and invalid signatures and unbound setup, and verify the default deny for Studio, assets, both dispatch endpoints and unintended methods. Only after these checks, add a Deployment Protection Exception for the dedicated voice hostname. Repeat the tests without the Vercel test access header and verify Vercel sign-in still protects Studio and the generated voice URL. [Vercel Deployment Protection Exceptions](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/deployment-protection-exceptions) · [Isolation test results](../acceptance/M6-integrated-qa-and-submission.md#staging-only-twilio-ingress)

Roll back before reassigning or reusing the voice hostname. In the M6 Vercel project's Deployment Protection settings, remove the exception for `handovr-m6-voice-preview.vercel.app` and confirm that a signed request without Vercel credentials is redirected to sign-in. Verify the Studio alias still points to its protected deployment and its health returns HTTP 200 via authenticated access. The voice alias can then be removed or pointed to a separately verified protected deployment. Obtain approval for a future Twilio cutover and its rollback before opening the window. Restore the original M1 callbacks and verify both destinations immediately when the run completes or aborts. [Vercel exception removal](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/deployment-protection-exceptions#removing-a-deployment-protection-exception)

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

## Review branch protections and future release

The root Vercel configuration disables Git-triggered deployments for the M6-D-R01, M6-E and M6-F review branches. M6-F's first push carries its exclusion. Retain these protections while the branches exist. For the future, prefer an owner-approved opt-in deployment policy with named protected release refs, isolated previews and explicit production approval. Review the policy with the Vercel project owner before any settings change. [Vercel Git configuration](https://vercel.com/docs/project-configuration/git-configuration)

The standard local package contains Studio static files, its API, health/info, protected dispatch and voice routes. The voice-only package contains the six signed voice endpoints and denies Studio and worker routes. Preview must stay isolated from production PostgreSQL and use separate scoped configuration and protected Studio access. Before future deployment, verify workload profiles, bounds, distinct runtime and migration grants, scheduling and worker protection, live alias exceptions limited to signed voice, actual Twilio callback assignments, approved operator and rollback targets. Record hosted evidence in the release checklist once separately authorized. [Release execution checklist](../release/release-execution-checklist.md)
