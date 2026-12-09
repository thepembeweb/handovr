# M2 adaptive discovery engine source acceptance

The follow-up [M2-R01 remediation report](M2-R01-adaptive-questioning-completion-reliability.md) records the fixes and new local acceptance evidence. The [M2-R02 candidate report](M2-R02-caller-intent-evidence-qualification.md) covers the subsequent work on caller intent and contextual evidence qualification. This page retains the original M2 candidate record.

## Candidate scope

The effective baseline is `0c40b8891c7b43f0c149b292255db709c9bb30aa`. It matches the accepted main branch and passed the baseline [GitHub Actions workflow](https://github.com/thepembeweb/handovr/actions/runs/48159538460). The local baseline run passed 248 tests, including 54 local PostgreSQL integration tests, with zero skips. It also passed the build, Vercel packaging, and the local packaged HTTP and signed WebSocket smoke tests.

The owner-approved [sequencing amendment](../../specs/04-implementation-roadmap.md#owner-approved-sequencing-amendment--2026-12-08-sast) authorizes deterministic discovery development and independent source review. The branch adds a compiled, typed LangGraph runtime, strict OpenAI proposals, bounded evidence context, authoritative application, weighted coverage, questioning and closure. The opt-in local integration runs through the accepted M1 voice safeguards with a scripted model and simulated discovery persistence. See the [runtime architecture](../architecture/m2-discovery-runtime.md).

## Review evidence

- The domain commands still assign scope, IDs and revisions. They enforce evidence eligibility, preserve conflicting claims as drafts and check admission against current consent and lifecycle.
- Local signed WebSocket tests exercise completed evidence before analysis, partial transcripts, cancellation, durable withdrawal, evidence-only shutdown, explicit stop, and the existing duration limit. The M1 default and the packaged runtime retain their accepted paths.
- The evaluation harness covers eight annotated primary cases and two transfer cases. It reports regression matching, provenance and deterministic security separately from real-model quality. See the [evaluation runbook](../runbooks/m2-discovery-evaluations.md).
- Review the exact commit and workflow linked in the draft PR, with particular attention to the simulation's commit boundary and the tests for confirmed commits after cancellation. The PR requests independent source review.

## Remaining gates

- M1-LA-001 still requires corroborated overlapping active Relay sessions.
- M1-LA-002 still requires caller-perceived median and p95 latency with samples.
- M1-LA-004 still requires real silence closure and durable evidence preservation.
- M1-LA-003 retains the narrow exact-charge and promotional-credit exception. M1-LA-005 retains the owner-approved Twilio routing.
- M2 real-model extraction quality, human-adjudicated semantic support, and live adaptive telephony require a separately authorized evaluation. The fixture run incurred zero provider spend.
- M3 owns durable transactional discovery state, operation recovery, usage and trace storage, and the downstream artifact job handoff. Integrated discovery release must satisfy the applicable live and persistence gates.

This candidate is for independent source review. Integrated live acceptance is pending.
