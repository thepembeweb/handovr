# GitHub Copilot repository instructions

Read the applicable repository specifications before making changes. Respect milestone boundaries, contract-first development and provider-independent package boundaries.

- TypeScript and strict typing are required. Do not use `any`.
- Zod schemas are the source of truth for external and model-facing data.
- Preserve evidence provenance and project/interview scope.
- The 80% coverage target is a progress indicator, never factual accuracy or a stop override.
- Do not add Redis, MongoDB, vector databases or extra brokers.
- Neon/Vercel remain M1-M3 concerns; M0 requires no external resources or credentials.
- Run the full validation suite before opening or updating an implementation PR.
