# M6-G-LA01-OWNER-R02 — Three-day snapshot reconciliation runtime

## Accepted authority

The accepted source baseline is `1963ea9317f6034afdad34dc9aa1455386650d77`, the PR #38 merge. Its exact post-merge CI passed. [PR #38](https://github.com/thepembeweb/handovr/pull/38) · [Baseline CI](https://github.com/thepembeweb/handovr/actions/runs/48992902300)

| Authority                   | Merge SHA                                  | Effective UTC          |
| --------------------------- | ------------------------------------------ | ---------------------- |
| Original policy, PR #33     | `d7dd31b16d343095f76287e2e4e2d839d9240249` | `2026-12-11T15:20:24Z` |
| Three-day amendment, PR #38 | `1963ea9317f6034afdad34dc9aa1455386650d77` | `2026-12-12T15:41:02Z` |

PR #38 was independently reviewed at `157e8b8e1999f7fdafd177eb9b2d951d3c082ec1`. The original expiration remains `2026-12-18T15:20:24Z`, exclusive. The runner verifies both merge ancestors against the precise clean execution source and requires a separate screening approval effective under the amendment. [PR #33](https://github.com/thepembeweb/handovr/pull/33) · [Policy amendment](M6-G-LA01-OWNER-R02-three-day-policy-amendment.md)

## Financial and temporal controls

| Control                  | Enforced value                                              |
| ------------------------ | ----------------------------------------------------------- |
| Policy version           | `M6-G-LA01-OWNER-R02-3D`                                    |
| Reconciliation method    | Snapshot with a separate delayed-posting contingency        |
| Daily exposure allowance | USD 0.010000000                                             |
| Exposure horizon         | 72 hours from the sealed original reconciliation, exclusive |
| Derived reserve          | `10_000_000n * 3n = 30_000_000n` or USD 0.030000000         |
| Minimum OpenAI hold      | USD 0.057000000, preserved across refreshes                 |
| Twilio hold              | USD 0.464000000, separate from the OpenAI ceiling           |
| Snapshot freshness       | Maximum 24 hours through final transport admission          |
| Original policy validity | 168 hours from the PR #33 merge                             |
| Screening cap            | USD 0.006000000 for the separately authorized slot          |

The historical fixture computes `250_000_000n - 4_476_235n - 57_000_000n - 30_000_000n - 6_000_000n = 152_523_765n`, or USD 0.152523765 remaining. This fixture does not establish current spending authority.

## Evidence and single-use controls

Approval, baseline, policy status, reconciliation and provenance records bind the current version and both authority identities. The amended baseline and status have distinct fixed IDs. Existing seven-day records remain historical. A refresh binds the original sealed snapshot and its predecessor, preserves held reserves and cumulative visible expenditure, and adds newly visible older-bucket charges to known unresolved exposure. The runner verifies the original archive digest and export provenance. The original 72-hour clock continues across refreshes.

The Nano execution marker retains its fixed pre-amendment ID. The runner rechecks current policy status, exact approval and financial time limits before transport. Superseded approvals cannot grant screening and the amendment cannot reopen a consumed attempt.

Strict reconciliation continues to require provider-confirmed posting completeness. Snapshot mode records the cutoff as unavailable, with unresolved delayed posting and explicit residual-risk acceptance. Provider posting completeness remains unverified.

The Nano envelope, production profiles, cache-write accounting, protected storage and the release-model pilot, including ruleset timestamp verification, retain their existing behavior.

## Offline validation

Focused tests cover both merge pins and ancestry, pre-amendment and expiry boundaries, exact reserves and ledger arithmetic, stale snapshots, cumulative backfilled and unresolved exposure, provenance, revocation, and the consumed slot.

| Windows validation with Node v22.19.0 and pnpm 10.28.1                        | Result                                          |
| ----------------------------------------------------------------------------- | ----------------------------------------------- |
| Frozen dependency install, formatting, lint, typecheck and build              | Passed                                          |
| Focused Nano, financial precision, protected storage and release-pilot suites | 313 passed, 3 Linux-only skips                  |
| Full unit and integration run with disposable loopback PostgreSQL 17          | 1,245 passed, 3 Linux-only skips                |
| Chromium end-to-end suite against the disposable database                     | 4 passed                                        |
| Offline quality manifest, exact Nano envelope and release-pilot manifest      | Zero provider requests or transport submissions |

The offline Nano envelope retained 7,879 bytes and SHA-256 `60eaab9fc5033cbc9048ff75c45ec423da98216ce30075984d2e4e1e1fc1e66a`. Local validation recorded no failures. Linux exact-head CI results are reported on the draft implementation PR. [Implementation branch CI](https://github.com/thepembeweb/handovr/actions?query=branch%3Am6-g-la01-owner-r02-3day-implementation)

## Post-release work

Independent source review and merge are pending. The owner must separately authorize the baseline seal, active policy status, and screening approval after a fresh financial preflight. No baseline was sealed during this implementation. Real approval deposits, execution markers, provider requests, paid inference, pilot tag claims, calls, hosted mutations, deployments, and reserve releases were zero. The release-model pilot was never authorized or executed by this assignment. Nano screening remains post-release and unauthorized.
