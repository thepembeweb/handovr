# M6-G-LA01-OWNER-R02 — Bounded delayed-posting reconciliation policy

## Executive summary

**Current owner-approved terms.** The owner approved snapshot-based reconciliation for the proposed one-request GPT-5.4 Nano discovery screen, confirmed both existing holds and accepted residual reporting risk. The fixed daily exposure limit remains USD 0.010000000; the current approved exposure window is **three days**, yielding a **USD 0.030000000** delayed-posting reserve. This 12 December 2026 owner amendment supersedes only the original seven-day exposure-window decision recorded with PR #33. The independent 24-hour snapshot freshness rule and all other safeguards remain unchanged. The policy validity window remains the original 168 hours from the verified PR #33 merge; this amendment does not restart or extend it. Until the separately reviewed runtime implementation is merged, no snapshot-policy screening admission is enabled. Provider posting-cutoff research remains stopped at the owner’s direction.

### Accepted baseline and current gate

Fetched `origin/main` and verified that it was the accepted PR #32 merge `91cd14eaf5a8005d49793ac5961201026284fcab`. GitHub recorded the merge at `2026-12-11T13:49:12Z` with PR head `c3e3da28b422ddb9f2daa018844554315ee621fd`. The exact merge's `push` CI run `48795831418` and its `validate` job completed successfully. [PR #32](https://github.com/thepembeweb/handovr/pull/32) · [Post-merge CI](https://github.com/thepembeweb/handovr/actions/runs/48795831418)

The accepted verifier requires a matching authoritative provider-confirmed posting cutoff and resolved delayed-posting status in the restricted reconciliation record. Freshness checks require a cutoff and pricing verification within 24 hours through final admission. Without that cutoff, even an exact sum of scoped Cost rows fails strict admission. **Provider posting-cutoff research stopped at the owner’s direction.** This package uses the recorded snapshot and makes zero provider requests. The separately named one-request screening document is absent from the accepted tree. The merged runner, its tests, PR #30 and the candidate and accounting records supply the control evidence. [Strict reconciliation](../../apps/api/scripts/discovery-nano-reconciliation.mjs) · [Screening runner](../../apps/api/scripts/discovery-nano-screen.mjs) · [PR #30](https://github.com/thepembeweb/handovr/pull/30) · [Candidate preparation](M6-G-nano-discovery-candidate-preparation.md) · [Accounting remediation](M6-G-LA01-R01-accounting-and-evidence-remediation.md)

## Historical snapshot

The redacted checkpoint records a Handovr-only OpenAI Cost readback on 11 December 2026. Both exports used Project and Line Item grouping, daily UTC buckets, the owner-confirmed Personal / Handovr scope and USD monetary rows. This packet uses the higher month-to-date view. The two periods overlap and the totals must not be summed. Original exports and full scope identifiers are retained at the existing restricted location. [Snapshot and observation metadata](M6-G-LA01-owner-authorization-checkpoint.md#fresh-read-only-cost-evidence)

| Observation                          | December 8–11 UTC        | December 1–11 UTC        |
| ------------------------------------ | ------------------------ | ------------------------ |
| Reporting period start               | `2026-12-08T00:00:00Z`   | `2026-12-01T00:00:00Z`   |
| Reporting period end, exclusive      | `2026-12-12T00:00:00Z`   | `2026-12-12T00:00:00Z`   |
| Export request observed locally      | `2026-12-11T12:43:35Z`   | `2026-12-11T13:15:25Z`   |
| Export generation timestamp          | Unavailable              | Unavailable              |
| Downloaded at, local file timestamp  | `2026-12-11T13:15:04Z`   | `2026-12-11T13:15:30Z`   |
| Last populated bucket end            | `2026-12-11T00:00:00Z`   | `2026-12-11T00:00:00Z`   |
| Monetary rows                        | 11                       | 15                       |
| Exact visible expenditure (USD)      | 0.003968725              | **0.004476235**          |
| Provider posting cutoff and evidence | Null / null, unavailable | Null / null, unavailable |

| Historical ledger input or reference                            |         USD |
| --------------------------------------------------------------- | ----------: |
| OpenAI cumulative acceptance ceiling                            | 0.250000000 |
| OpenAI recorded month-to-date visible expenditure               | 0.004476235 |
| OpenAI existing held reserve                                    | 0.057000000 |
| Provisional allowance after the existing hold                   | 0.188523765 |
| Proposed Nano screening cap                                     | 0.006000000 |
| Provisional allowance after cap, before delayed-posting reserve | 0.182523765 |
| Twilio historical acceptance ceiling                            | 2.000000000 |
| Twilio existing held reserve                                    | 0.464000000 |

The snapshot supplies historical inputs only. Current outstanding commitments, delayed charges and A1 attribution remain unresolved. The export timestamps establish observation metadata. The last populated bucket end describes a reporting interval. The blank December 11 bucket supplies no expenditure or completeness evidence. [Owner checkpoint](M6-G-LA01-owner-authorization-checkpoint.md) · [Release owner decisions](M6-F-LA01-owner-release-decisions.md#financial-sequencing-and-live-acceptance)

## Accounting model

| Ledger category                  | Treatment                                                                                                                                                                                      |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visible posted expenditure       | Exact total of reconciled Handovr USD Cost rows covering the acceptance ledger period. Estimates, token counters and expected charges are excluded.                                            |
| Existing held reserves           | The OpenAI hold remains protected in full and is deducted from the OpenAI ceiling. Twilio has its own ceiling and hold.                                                                        |
| Delayed-posting exposure reserve | Additional owner-approved contingency for prior incurred Handovr charges still invisible and outside identified holds. Compute it from a fixed daily amount and an explicitly selected window. |
| Proposed screening expenditure   | Reserve the full cap separately for one possible future screening. The existing USD 0.004750000 planning estimate cannot replace this reserve.                                                 |
| Remaining unallocated allowance  | Ceiling less visible posted expenditure and all three OpenAI reservations. It is conditional on the snapshot and approved contingency.                                                         |
| Residual provider reporting risk | Charges may appear after the window, exceed the daily or total contingency, or both. Actual exposure remains unbounded by the policy and total expenditure could exceed the ceiling.           |

```text
delayedPostingExposureReserve =
    dailyUnpostedExposureLimit × postingExposureWindowDays

remainingBeforeScreening =
    acceptanceCeiling
  - visiblePostedExpenditure
  - existingHeldReserves
  - delayedPostingExposureReserve

remainingAfterReservations =
    remainingBeforeScreening
  - proposedScreeningReserve
```

Use the accepted canonical nonnegative USD strings with nine fractional digits at the record boundary. Parse money to `BigInt` nanodollars, multiply by the validated integer day count converted to `BigInt` and use exact integer aggregation, subtraction and comparison. Sum raw export decimals only after checking exact conversion to nanodollars. Block when the source cannot be reconciled without rounding. A negative internal result blocks before any admissible record can be written. Preserve the accepted helper and the strict-mode verifier. [Canonical USD helper](../../apps/api/scripts/financial-decimal.mjs) · [Current arithmetic tests](../../apps/api/tests/financial-decimal.test.mjs)

The new reserve is an owner-approved financial allowance. It establishes no provider posting watermark, guarantees no maximum or completeness, and supplies no usage or cost record. Record and investigate unresolved charges through ordinary financial reconciliation. A charge known or evidenced to exceed the applicable contingency blocks admission even when there is apparent room under the ceiling.

### Protected reserve coverage and overlap

The historical OpenAI ledger allocates USD 0.054000000 to earlier cancellation, M6-LIVE-001 and diagnostic reserves (USD 0.020000000, USD 0.020000000, USD 0.008000000, USD 0.003000000 and USD 0.003000000) and USD 0.003000000 to the unresolved A1 charge. That documents operational and unresolved-activity allocations. The record does not establish current settlement or item-level attribution, including A1, or support treating any of the hold as general discretionary capacity. The Twilio USD 0.464000000 hold comprises USD 0.420000000 for historical Relay and USD 0.044000000 for earlier calls. Keep both holds protected. [OpenAI allocation ledger](M6-B4-LA01-controlled-prompt-compactness-comparison.md#owner-authorization-and-expenditure) · [Twilio allocation ledger](M6-C-LA01-R01-remaining-studio-admission-consent.md#consumption-and-financial-reconciliation)

Keep a mapping of identified charges to their existing holds. Keep known held items out of the proposed additional exposure classification. Where posting cannot be attributed, keep the new amount in visible expenditure, preserve both reserves and record the possible conservative overlap explicitly. Where a charge is linked to an existing hold, record the linkage once and keep the hold protected until independent reconciliation and separate written owner approval for any future change. Do not silently net charges against either reserve. Where unrelated commitments exist, the reconciliation must explicitly account for them or block.

### Exact illustrative scenarios

The historical baseline before delayed exposure is `250000000n - 4476235n - 57000000n = 188523765n` nanodollars. Subtracting `6000000n` for screening alone gives `182523765n`. USD 0.010000000 per day remains the approved policy amount. The comparison retains the one-, three- and seven-day alternatives. The original seven-day decision from PR #33 was superseded by the owner’s 12 December 2026 amendment; **three days is the current approved internal exposure horizon**, producing a USD 0.030000000 reserve.

| Days | Daily exposure (USD) | Exposure reserve (USD) | Available before cap (USD) | Remaining after USD 0.006000000 cap (USD) | Cap fits |
| ---: | -------------------: | ---------------------: | -------------------------: | ----------------------------------------: | -------- |
|    1 |          0.010000000 |            0.010000000 |                0.178523765 |                               0.172523765 | Yes      |
|    3 |          0.010000000 |            0.030000000 |                0.158523765 |                               0.152523765 | Yes      |
|    7 |          0.010000000 |            0.070000000 |                0.118523765 |                               0.112523765 | Yes      |

Each row multiplies `10000000n` by the day count, then subtracts that reserve and `6000000n` from `188523765n`. The currently approved three-day window leaves **USD 0.152523765** after the cap on this historical ledger. The seven-day row is retained only to document the superseded PR #33 decision. The ledger can change. Recheck affordability and all admission conditions using a fresh snapshot within the unchanged 24-hour freshness limit.

| Boundary example (one day)                                        | Exposure reserve (USD) | Available before cap (USD) | Remaining after cap (USD) | Financial result         |
| ----------------------------------------------------------------- | ---------------------: | -------------------------: | ------------------------: | ------------------------ |
| Largest reserve that still fits with this snapshot and cap        |            0.182523765 |                0.006000000 |               0.000000000 | Exact fit                |
| Reserve one nanodollar above the fit threshold                    |            0.182523766 |                0.005999999 |              -0.000000001 | Blocked                  |
| Reserve one nanodollar above available allowance before screening |            0.188523766 |               -0.000000001 |              -0.006000001 | Blocked before screening |

Negative values in the table describe rejected calculations. A valid reconciliation record uses nonnegative canonical amounts.

## Exposure lifecycle and admission

1. **Establish.** For a future authorized reconciliation, the designated operator and independent observer capture a new, project-specific Cost snapshot across the acceptance ledger period. Record exact scoped rows, export digest, reporting period, observed request and download times and generation time where available. Record unavailable generation explicitly. Verify observation chronology, currency, scope, row uniqueness and totals at the restricted destination. Set posting completeness to unverified. Bind the snapshot to the exact written policy approval. Record unresolved amounts and attribution, the held-reserve mapping, both extra reservations, remaining allowance and the accepted residual risk. Start the internal horizon at the sealed initial reconciliation timestamp. Count approved days as 24-hour UTC intervals.
2. **Maintain.** Protect the reserve throughout the horizon. Reconcile a comparable full-period snapshot at each subsequent decision and before final admission. Include newly visible charges even if they land in older buckets, and retain the revised visible posted total. Measure cumulative newly visible pre-screening charges against the initial snapshot for the entire horizon, without resetting the comparison baseline at each refresh or offsetting new exposure with unrelated corrections or credits. Record differences with scoped evidence. Block if newly visible charges exceed the approved exposure reserve, if a known unresolved amount exceeds its applicable contingency, or if the difference cannot be reconciled. Keep all holds, including the separate cap while screening exposure is uncertain.
3. **Expire.** Expiry blocks reuse of the reconciliation. Keep the reserves held. Require a new scoped Cost snapshot, exact updated visible expenditure, explicit treatment of unresolved exposure and a new reconciliation decision. Changing or releasing the exposure reserve requires written owner approval. Carry forward unresolved items and the protected reserve into any subsequent decision, with explicit accounting for overlap. A new horizon and its reference snapshot require an affirmative reconciliation decision. Elapsed time supplies no evidence that charges have settled.

The approved internal snapshot age is at most 24 hours through final admission. Measure from verifiable export generation when available. Otherwise use the documented local export request time paired with its verified original download. Require `request ≤ download ≤ reconciliation ≤ final admission` where request time is recorded, and `generation ≤ download` where generation is available. A later copy or download of an older export cannot reset freshness. These are internal observation-time controls. The existing 24-hour pricing check still applies.

### Fail-closed conditions

- The exact mode, policy version, daily limit, positive integer window, freshness rule, validity dates or residual-risk acknowledgement lack trusted written owner approval. Approval is absent, expired, revoked, substituted or mismatched to the scope and reconciliation identity.
- The reserve cannot be calculated exactly, an amount has invalid precision, a day count is invalid or exceeds an approved or affordable bound, the existing hold cannot be preserved, the posted amount exceeds the ceiling or the cap cannot fit.
- The snapshot is stale under the approved internal rule, lacks trustworthy observation metadata, has ambiguous project attribution, includes a non-USD monetary row, has an invalid digest, or contains duplicate, mismatched or unreconcilable financial rows. Blank buckets, export timestamps and bucket boundaries cannot substitute for posting evidence or prove zero charges.
- A newly visible charge total exceeds the exposure reserve, known unresolved expenditure exceeds its applicable contingency, or an earlier screening attempt remains uncertain.
- The separate screening authorization or any existing single-use execution control is unavailable. Preserve the restricted evidence, designated operator and observer, final preflight, exact source and envelope checks and exclusive durable marker. Reconciliation or policy renewal cannot reopen a consumed attempt.

## Owner decisions and confirmed terms

The release owner confirmed the following terms in writing on 11 December 2026 SAST. Use the authoritative GitHub `mergedAt` and merge commit for PR #33. The effective time is inclusive and expiry is exclusive, exactly 168 hours after the merge. An open or unverified PR leaves the policy inactive. Implementation or approval of a later screening cannot start or extend this policy window. [Policy PR #33](https://github.com/thepembeweb/handovr/pull/33)

| Decision                  | Owner disposition and review terms                                                                                                                                                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A · Reconciliation policy | Approved snapshot-based reconciliation with a separate delayed-posting reserve and 24-hour snapshot freshness. Policy validity begins at the verified PR #33 merge and expires 168 hours later.                                                                                      |
| B · Daily exposure        | Confirmed fixed `dailyUnpostedExposureLimitUsd` of `"0.010000000"`.                                                                                                                                                                                                                  |
| C · Exposure window       | Confirmed `postingExposureWindowDays` of `7`.                                                                                                                                                                                                                                        |
| D · Existing holds        | Confirmed separate protection of OpenAI USD 0.057000000 and Twilio USD 0.464000000. Future changes require independent evidence and specific written owner approval.                                                                                                                 |
| E · Residual risk         | Accepted that reporting completeness remains unverified and that charges may arrive after the horizon or exceed the reserve and the acceptance ceiling.                                                                                                                              |
| F · Screening execution   | Deferred until after implementation. Require independent review, fresh preflight and separate written authorization for the exact source, model, envelope, operator, host, observer, restricted retention, price evidence, observation window and one-request USD 0.006000000 limit. |

This review records the confirmed terms and authorizes preparation of a separate draft implementation for review. Stage B, the approval deposit, the execution marker, paid inference, model promotion and releases of existing reserves require their own applicable authority. [Owner decision register](../release/owner-decision-register.md) · [Release readiness R20 and R28](../release/release-readiness-register.md)

## Superseding owner amendment — 12 December 2026 (SAST)

The owner confirmed in writing on 12 December 2026 that the original seven-day exposure-window decision recorded in PR #33 is superseded. This amendment changes **only Decision C and the derived delayed-posting exposure reserve**. It does not withdraw or broaden the approved snapshot-based reconciliation method.

| Decision                  | Current owner-approved term                                                                                  | Effect                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| A · Reconciliation policy | Snapshot-based reconciliation with a separate delayed-posting exposure reserve                               | Unchanged from PR #33                                                    |
| B · Daily exposure        | USD 0.010000000 per day                                                                                      | Unchanged from PR #33                                                    |
| C · Exposure window       | **3 days (72 hours)**                                                                                        | Supersedes the original 7-day term                                       |
| Derived exposure reserve  | **USD 0.030000000**                                                                                          | Replaces the original USD 0.070000000 reserve                            |
| D · Existing holds        | OpenAI USD 0.057000000 and Twilio USD 0.464000000 remain separately protected                                | Unchanged                                                                |
| E · Residual risk         | Accepted; charges may arrive after the selected horizon or exceed the reserve and acceptance ceiling         | Unchanged                                                                |
| Snapshot freshness        | At most 24 hours through final admission                                                                     | Unchanged                                                                |
| Policy validity           | Original PR #33 validity: effective at its verified merge and expires 168 hours later, exclusive             | Unchanged; this amendment does not restart or extend the validity period |
| F · Screening execution   | Requires separate written authorization after runtime implementation, independent review and fresh preflight | Unchanged; no inference authorized                                       |

### Current historical arithmetic

Using the recorded historical MTD snapshot only:

```text
acceptance ceiling                 0.250000000
visible MTD expenditure           -0.004476235
existing protected OpenAI hold    -0.057000000
three-day delayed-posting reserve -0.030000000
proposed screening cap            -0.006000000
                                  ------------
provisional remaining              0.152523765
```

All amounts use canonical nine-decimal USD strings and exact BigInt nanodollar arithmetic. This is a historical illustration, not a fresh financial reconciliation, current budget certification or execution authorization.

### Implementation and execution boundary

The owner authorizes preparation of a separate, draft runtime implementation for independent review using the amended three-day parameter. The implementation must preserve the strict provider-cutoff mode as a distinct option, enforce the 24-hour snapshot freshness rule, preserve both existing holds, use the three-day reserve, and fail closed on stale, mismatched, excessive or unreconciled exposure. It must not claim provider posting completeness.

This amendment does not authorize an approval deposit, execution marker, Nano inference, retries, fallback, artifact synthesis, live calls, provider deployment, model promotion, reserve release or publication. The proposed one-request Nano screen remains subject to a later, separate written execution authorization.

The original PR #33 approval remains in the history as the superseded decision record. This amendment is the current owner direction for Decision C. [Original policy PR #33](https://github.com/thepembeweb/handovr/pull/33) · [Superseding owner instruction](../release/owner-decision-register.md#m6-g-la01-owner-r02-owner-amendment-12-december-2026-sast)

## Proposed future contract

This sketch describes the restricted reconciliation evidence and its linkage to a separate screening approval. Use strict Zod schemas and infer input and parsed TypeScript types. Reuse the existing nanodollar parser, UUID evidence references, SHA-256 digest convention, UTC datetime parsing and restricted project scope. Keep raw Cost rows in the referenced reconciliation evidence and bind the new record to that evidence and to the trusted policy approval. Maintain the accepted strict mode as a separate validation path.

```typescript
type DelayedPostingReconciliationInput = {
  policyVersion: string;
  reconciliationMode: "owner_approved_snapshot_with_exposure_reserve";
  assignment: "M6-G-LA01";
  reconciliationRef: string;
  initialReconciliationRef: string;
  sourceExportSha256: string;
  sourceProjectScope: { organizationId: string; projectId: string };
  currency: "USD";
  visiblePostedUsd: string;
  existingHeldReserveUsd: string;
  dailyUnpostedExposureLimitUsd: string;
  postingExposureWindowDays: number;
  delayedPostingExposureReserveUsd: string;
  proposedScreeningReserveUsd: string;
  remainingAfterReservationsUsd: string;
  exportRequestedAt: string | null;
  exportGeneratedAt: string | null;
  downloadedAt: string;
  reportingPeriodStart: string;
  reportingPeriodEnd: string;
  reconciledAt: string;
  exposureWindowStartedAt: string;
  cutoffStatus: "unavailable";
  providerPostingCutoff: null;
  postingCutoffEvidence: null;
  delayedPostingStatus: "unresolved";
  residualReportingRiskAcknowledged: true;
  ownerPolicyApprovalRef: string;
  policyApprovalAt: string;
};
```

The referenced owner policy supplies the approval authority, effective and expiry dates, approved scope, mode, version, exact parameter values, internal freshness rule and residual-risk acceptance. Authenticate the approval reference before comparing record fields against it. Recompute derived money, snapshot age and horizon expiry from verified inputs. Require a positive safe-integer day count within the approved horizon and convert it to `BigInt` for the reserve product. Check that the restricted snapshot matches the approved scope, SHA-256 digest and reporting period, and bind observed charges and risk dispositions to both the initial and current reconciliation records. Keep pricing evidence and the distinct single-use execution approval on their existing paths. Avoid logging raw financial rows, identifiers, keys or other restricted evidence. [Reconciliation conventions](../../apps/api/scripts/discovery-nano-reconciliation.mjs) · [Existing admission regressions](../../apps/api/tests/discovery-nano-screen.test.mjs)

## Future deterministic regression matrix

Use fixed clocks, synthetic USD rows, isolated temporary storage and an injected transport. Rejected admissions must leave the execution marker uncreated and make zero transport submissions. Reused or uncertain attempts must keep the original marker protected. No test in this matrix requires a provider connection or operator evidence.

| Area       | Cases and expected behavior                                                                                                                                                                                                                                                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arithmetic | Reconcile exact visible USD rows and existing protected reserve. Check the fixed daily amount, 1-, 3- and 7-day reserves, the separate cap and all exact balances above. Test exact fit, one nanodollar on each side, a negative remainder, visible spend above ceiling, hold below minimum, invalid canonical precision and source rows with sub-nanodollar precision.                     |
| Approval   | Reject a missing daily limit, missing window, zero, fractional or excessive days, missing or false risk acknowledgement, unapproved mode, absent, future-dated or expired approval, stale or invalid observation times and mismatched approved project. Verify that the strict path still rejects an unavailable cutoff.                                                                    |
| Lifecycle  | Add newly visible charges within, at and above the reserve, including older-bucket backfill across multiple snapshots. Do not offset new charges with unrelated credits. Block at window expiry. Require a fresh snapshot, unresolved-charge disposition and new decision after expiry. Reject unapproved reserve release, duplicate screening authorization and uncertain prior execution. |
| Security   | Reject tampered parameters, substituted approval references, mixed organization or project rows, invalid currency, mismatched snapshot digest, duplicate reconciliation identities and inconsistent recomputed balances. Preserve exclusive marker creation under concurrent admission, restart and storage failure.                                                                        |

Prepare the requested separate implementation-only review package with strict-mode compatibility, Zod contracts, exact nanodollar reconciliation and the offline matrix above. Require independent source review and passing checks before asking for a fresh restricted snapshot and the separate Decision F. M6-B4-R02 cache-write pricing remains deferred to Phase 2. The accepted estimator, cache-write uncertainty handling, production model configuration and deadlines, no-retry policy and restricted accounting controls continue to apply.

## Stage B restrictions

**Stage B is unauthorized and unexecuted.** This is a documentation and owner-decision checkpoint. Paid inference, Nano, Luna and other model requests, retries, fallbacks, artifact synthesis, telephone calls, live Relay sessions, provider deployments, hosted database mutations, Twilio routing changes, approval deposits and execution markers all have a limit of zero. Historical budget calculations create no financial reservation, release or execution authority.
