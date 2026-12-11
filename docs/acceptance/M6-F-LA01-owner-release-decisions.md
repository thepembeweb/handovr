# M6-F-LA01 owner release decisions

## Executive summary

The Handovr release owner approved the separate public repository strategy, the proposed public-source policy and the current MVP feature freeze in writing on **11 December 2026 (SAST)**. This is a partial owner decision record for independent review. Release remains blocked. [Owner decision register](../release/owner-decision-register.md) · [Readiness register](../release/release-readiness-register.md)

## Accepted baseline and CI

- [PR #27](https://github.com/thepembeweb/handovr/pull/27) merged at `f248f2375319b79360c36857a1d71a1ef1b3e91b`. Fetched `origin/main` matched the merge with zero intervening commits. The dedicated review worktree started clean at that SHA.
- The [independent predecessor review](https://github.com/thepembeweb/handovr/pull/27#pullrequestreview-6288823311) accepted `af2ac22ca427cca269dee16987ebee912a25c5d7` for offline preparation only. Its [exact-head CI](https://github.com/thepembeweb/handovr/actions/runs/48652590844) passed. Local export validation and scans were operator-attested in that review.
- The [post-merge `main` workflow](https://github.com/thepembeweb/handovr/actions/runs/48655076723) and its [validate job](https://github.com/thepembeweb/handovr/actions/runs/48655076723/job/149540532374) passed for the exact merge SHA on a push to `main`. The draft review PR carries the identity and CI for this decision record.

## Explicit owner decisions

The authority for each entry is the Handovr release owner's written checkpoint response dated **11 December 2026 (SAST)**. The canonical register records the scope, exclusions and resulting dependencies for each approval.

| ID     | Explicit decision                                                                                                                |
| ------ | -------------------------------------------------------------------------------------------------------------------------------- |
| A / 12 | Option B. Keep the engineering repository private and plan a separate clean public submission repository named `handovr-public`. |
| B      | Approve the proposed public-source inclusion, exclusion and sanitized substitution policy.                                       |
| K      | Freeze the current MVP feature scope.                                                                                            |

## Pending and deferred decisions

The owner directed that the remaining items stay pending. Ownership and publication rights, project license, notices, discovery and artifact evaluation directions, A1 reviewer authorization, financial reconciliation sequencing, live acceptance disposition, release scope, and judge operations and funding are pending. The existing live and financial execution deferrals remain effective. Deployment, demo capture, publication, final submission and the freeze of immutable release identities retain their existing approval gates. This checkpoint records zero rejected items.

## Publication strategy and public-source scope

Approved option B keeps `thepembeweb/handovr` and its engineering history private. Plan `handovr-public` as a separate clean source repository. Separate approvals are required for remote repository creation and publication.

The approved policy carries forward the explicit allowlist for functional source, build inputs, migrations, deterministic tests, fixtures, CI, lockfile, public setup, architecture and judge instructions, subject to approved license, notices and provenance. It excludes private evidence, operator records and settings, restricted material, credentials, uncleared media and generated outputs. Retain original-work evidence privately. The prior inventory had 310 tracked inputs, 187 byte-identical retained files, 123 exclusions, five public documents and one provenance manifest, for 193 files. It predates PR #27's packaging correction. M6-F-OBS-001 requires regeneration or reverification against the actual approved release source, including exact hashes, build and security checks. The retained export stays in place. [Public-source policy](../release/public-candidate/scope.json) · [Publication audit](../release/publication-audit.md)

## Rights, licensing and notices

All nine owner attestations remain pending. They cover original application ownership, contributors, employer and client restrictions, third-party code and dependencies, SDK and API terms, synthetic data, product name and branding, screenshots and media, and participant recording and publication consent. Project license, final copyright details and obligations for the exact shipped notice inventory remain pending. R23 and R24 stay blocked. [Dependency license review](../release/dependency-license-review.md)

## Discovery and artifact evaluation

Discovery direction is pending. `gpt-5.4-nano-2026-03-17` remains a proposed offline candidate. The legacy shutdown on 14 January 2027 precedes the 17 February 2027 support horizon. Keep the production v3 discovery prompt, current configured profiles, disabled production streaming and the 6.5-second discovery deadline. Luna and the compact prompt remain evaluation-only.

Artifact direction is pending. `openai-6-luna-artifact-v1` remains the registered first evaluation candidate with scripted evidence. Real synthesis, human faithfulness and confirmed durable six-artifact publication against the 120-second target remain open. GPT-6.1 Terra remains unregistered. Production promotion requires separate measured evidence and written authority for each workload. [M6-D model and quality evidence](M6-D-real-model-quality-and-release-readiness.md)

## Human adjudication

A1 reviewer and access authorization are pending. The retained record and pinned fixture digests are identified in the existing worksheet. Require one-to-one claim and scoped source-reference matching, independent semantic judgment, and review of duplicates, omissions, conditions, exceptions, uncertainty and units. The authorized human reviewer records the disposition and rationale. Keep the restricted record in its approved local store. [A1 worksheet](../runbooks/m6-d-human-adjudication.md#a1-restricted-record)

## Financial sequencing and live acceptance

Financial reconciliation remains deferred. Keep the historical OpenAI **USD 0.05700000** and Twilio **USD 0.464** reserves held, with current ceilings and provider receipt classifications. M6-B4-R02 remains deferred to Phase 2. Keep all stopped comparison slots closed. Dependent paid work requires reconciled financial evidence and new workload-specific approval. [Historical ledger](../release/judging-operations-plan.md#historical-acceptance-ledger)

Live execution remains deferred. M1-LA-001 concurrent active Relay sessions, M1-LA-002 caller-perceived response latency and M1-LA-004 live silence closure remain open. Retain consent, privacy and scoped evidence controls and the accepted durable caller-stop remediation. A live window requires verified models, financial readiness, exact staging and rollback evidence, named callers and distinct telephony and paid-model approvals. [LA02](M6-C-LA02-controlled-live-voice-acceptance.md) · [Caller-stop acceptance](M6-D-R01-durable-caller-stop-assessment-integrity.md)

## Judge operations

Separate funding and access decisions remain pending. They include calling regions, a free test route, primary and backup support, judging-period availability, alerts and infrastructure funding. Historical acceptance funds remain scoped to acceptance. Judge access and the live demonstration remain required for submission. [Judging operations](../release/judging-operations-plan.md) · [Competition requirements](../release/competition-requirements.md)

## MVP feature freeze

The owner froze the current MVP feature scope. Outbound calls, long-session continuation, enterprise connectors, multi-expert reconciliation, additional artifact types, broad orchestration redesign and Phase 2 accounting remain outside it. Future work may address proven blockers within the existing scope under separate approval. The freeze of exact release source, package, deployment, judge instruction and video identities remains pending under register item 14. [Freeze runbook](../runbooks/m6-release-freeze.md)

## Remaining release blockers

Qualify supported production discovery and artifact models, complete real-model quality and human review, reconcile finances, close the mandatory live voice checks, and verify the integrated deployed Studio journey. Verify funded free judge access and support. Clear publication rights and notices, select a license, verify the final public source, capture the genuine live-call demonstration, and check eligibility and final entry fields. Final release, publication and submission require their own sign-offs.

M6-F-OBS-001 through OBS-005 remain open for exact-source export regeneration or reverification, consideration of deterministic exporter regression coverage, handling unexpected nested compiler metadata if encountered, unresolved license, notices and rights, and verification of final competition eligibility and entry requirements. [Independent review observations](https://github.com/thepembeweb/handovr/pull/27#pullrequestreview-6288823311)

## Next authorized preparation and execution boundaries

The approved planning inputs are the separate repository strategy, source policy and MVP feature scope. This checkpoint authorizes recording and private draft review of those decisions. Initiating an export, discovery or artifact evaluation, financial reconciliation, live acceptance, release or judging package requires the applicable separate approval.

Paid inference, paid synthesis, calls, live Relay interviews, deployments, hosted data changes, Twilio routing changes and model promotions were all zero. Public repository creation, visibility changes, video uploads, publication and competition submission were all zero. The only configuration change adds the exact draft review branch to the existing Git deployment exclusions. [Vercel Git configuration](https://vercel.com/docs/project-configuration/git-configuration)
