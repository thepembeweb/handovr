# ADR 003 · Vercel Node.js voice runtime

Decision reviewed against provider documentation on 2026-12-08. The target architecture is Vercel Node.js 22 with Fluid Compute and Neon PostgreSQL. The Build Output API package puts Vite assets and exact API paths in one deployment. Each function imports the Fastify HTTP server bundle. The stream function attaches the native Node upgrade listener and `ws`. Webhook and WSS paths avoid rewrites so the signature checker can verify the exact canonical target. Development uses that same Fastify app directly.

Vercel documents native WebSockets, including exporting a Node HTTP server, with connections bounded by Function duration. Its Fastify documentation shows native Fastify deployment as a single Function. The M1 bundle exports the HTTP server explicitly and packages the stream route independently to manage its duration. The local artifact smoke test exercises both HTTP and an authenticated RFC 6455 upgrade with synthetic fixtures. Vercel edge routing, protection, handshake URL behavior and actual WSS lifetime require checks on the deployed artifact.

The packaged stream Function requests 300 seconds and HTTP Functions request 15 seconds. Vercel documents 300 seconds maximum on Hobby and 800 seconds on Pro or Enterprise under the standard Fluid Compute limits. Any higher limits require separate project verification. The live cap is the shortest of the requested interview duration (the stored default in M1), absolute interview maximum, deployment cap and configured Function lifetime less the reserve and monotonic setup elapsed time. Setup elapsed time reduces only the Function budget. Build Output packaging and the deployment entry point share the stream maximum. Speech and silence do not extend the total deadline. Defaults use up to 240 seconds live after a 60-second reserve against a verified 300-second function. The reserve covers cold start, upgrade, model cancellation, database writes, TwiML handoff, and margin. This cap cannot meet the general 15- or 30-minute interview targets in one call. M1 leaves both interview settings intact. No deployed cold start, idle timeout, regional latency, or concurrency was measured. The local runtime pings the socket every 20 seconds, checks for a pong and ends an interview on continued silence.

Dispatch uses an authenticated HTTPS invocation that claims one leased SQL job and writes a harmless completion timestamp. An operator or supported Vercel schedule can invoke it with a bearer secret while the browser is closed. The route uses GET for Vercel Cron compatibility. It requires bearer authorization and sends private or no-store directives for browsers, CDNs and Vercel on every response path. HEAD and other unsupported methods cannot dispatch jobs. Each authorized GET may claim one available job. The repository ships without a schedule enabled. Hobby scheduling is daily at most and timing is approximate. Vercel Queues would add a separate delivery mechanism and plan-specific metering without improving this single-job proof. Deploy and invoke once within the authorised budget to complete the gate.

## References verified on 2026-12-08

- [Vercel WebSockets](https://vercel.com/docs/functions/websockets)
- [Fastify on Vercel](https://vercel.com/docs/frameworks/backend/fastify)
- [Vercel Functions limits](https://vercel.com/docs/functions/limitations)
- [Build Output API function configuration](https://vercel.com/docs/build-output-api/primitives#functions)
- [Vercel deployment protection](https://vercel.com/docs/deployment-protection)
- [Vercel cache-control directives](https://vercel.com/docs/caching/cache-control-headers)
- [Cron limits and usage](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)
- [Vercel Queues](https://vercel.com/docs/queues)
- [WebSockets general availability](https://vercel.com/changelog/websocket-support-is-now-generally-available)
- [Vercel WebSocket runtime behavior](https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections)
