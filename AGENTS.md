# Repository agent instructions

- Read the applicable specifications under `specs/` before implementation; `specs/06-infrastructure-decisions.md` controls infrastructure choices.
- Keep M0 limited to foundation and contracts. Do not implement M1-M6 functionality.
- Use Zod as the runtime contract source of truth and infer TypeScript types from schemas.
- Shared contracts must not depend on provider SDKs or application packages.
- Preserve project/interview scope and source-turn evidence. Never infer undocumented facts.
- Treat model output as an untrusted proposal. Validate and apply it deterministically.
- Keep secrets in environment variables; never log or commit credentials, connection strings or invite codes.
- Use deterministic domain logic for coverage and lifecycle decisions.
- Run `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` before review.
- Report simulated or unverified acceptance clearly. Do not fabricate live-provider evidence.
