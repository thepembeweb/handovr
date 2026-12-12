# M6-G-LA01-OWNER-R02 — Three-day policy amendment

**Owner decision received:** 12 December 2026 (SAST)  
**Status:** Approved policy amendment; runtime implementation pending independent review.  
**Original decision:** PR #33, merged as `d7dd31b16d343095f76287e2e4e2d839d9240249`.  
**Current documentation baseline:** `02ffcbe28aaa83f0c4d5ed23fb6ad129ca4a35fd`.

## 1. Decision

The owner accepted the recommendation to supersede the seven-day exposure window previously approved under M6-G-LA01-OWNER-R02. The current exposure window is **three days (72 hours)**.

## 2. Confirmed terms

| Decision                         | Current approved term                                                                       | Disposition                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Reconciliation method            | Snapshot-based reconciliation with a separate delayed-posting exposure reserve              | Retained                                           |
| Daily unposted-exposure limit    | USD 0.010000000                                                                             | Retained                                           |
| Exposure window                  | **3 days**                                                                                  | Supersedes original 7 days                         |
| Delayed-posting exposure reserve | **USD 0.030000000**                                                                         | Replaces original USD 0.070000000                  |
| Existing OpenAI reserve          | USD 0.057000000                                                                             | Preserve separately; no release or reallocation    |
| Existing Twilio reserve          | USD 0.464000000                                                                             | Preserve separately; no release or reallocation    |
| Snapshot freshness               | Maximum 24 hours through final admission                                                    | Unchanged                                          |
| Residual reporting risk          | Accepted; charges may arrive after the window or exceed the reserve and acceptance ceiling  | Unchanged                                          |
| Policy validity                  | Original PR #33 effective/expiry window, 168 hours from its verified merge                  | Unchanged; amendment does not restart or extend it |
| Screening execution              | Separate written authorization after implementation, independent review and fresh preflight | Not authorized by this amendment                   |

This amendment changes only the exposure-window parameter and its derived reserve. It does not change the daily allowance, reconciliation mode, snapshot freshness, existing holds, residual-risk acknowledgement, policy validity or execution gates.

## 3. Exact historical arithmetic

Using the latest recorded historical MTD snapshot, not a fresh authorization:

| Component                         |             USD |
| --------------------------------- | --------------: |
| Acceptance ceiling                |     0.250000000 |
| Visible MTD expenditure           |     0.004476235 |
| Existing protected OpenAI reserve |     0.057000000 |
| Three-day exposure reserve        |     0.030000000 |
| Proposed screening cap            |     0.006000000 |
| **Provisional remaining**         | **0.152523765** |

Exact nanodollar arithmetic:

```text
250000000 - 4476235 - 57000000 - 30000000 - 6000000
= 152523765 nanodollars
= USD 0.152523765
```

The amount is illustrative. A fresh scoped snapshot, current commitments, reserve mapping and all runtime admission checks remain necessary. The USD 0.057 OpenAI reserve and USD 0.464 Twilio reserve remain protected.

## 4. Validity and freshness

The original PR #33 policy validity period remains effective from the verified merge timestamp and expires 168 hours later, exclusive. The amendment does not reset or extend that period. The internal snapshot freshness limit remains 24 hours through final admission. The three-day exposure window is a separate 72-hour horizon beginning at the sealed initial reconciliation timestamp for a future approved reconciliation.

No provider-confirmed posting cutoff is claimed. The owner has instructed that further investigation of such a cutoff stop. Export generation/download timestamps and populated bucket boundaries must not be represented as provider posting completeness.

## 5. Implementation authority and restrictions

The owner authorizes preparation of a separate draft runtime implementation for independent review using the three-day exposure window. The implementation must preserve the strict reconciliation mode as a separate path, bind the approved policy parameters to the reconciliation record, recompute all amounts using BigInt nanodollars, enforce 24-hour snapshot freshness, preserve existing holds, monitor cumulative newly visible charges against the initial snapshot, block on exposure overruns and require a fresh reconciliation after expiry.

This amendment does **not** authorize:

- Creating a screening approval deposit or execution marker.
- Paid Nano, Luna or other model inference.
- Retries, fallback, artifact synthesis or live calls.
- Provider deployments, hosted mutations or Twilio routing changes.
- Model promotion, reserve release or publication.
- Execution of the one-request Nano screening.

The Nano screening requires separate written owner authorization after runtime implementation, independent source acceptance and merge, successful merged-main CI, fresh financial preflight, verified project/pricing prerequisites, named operator and observer, approved restricted evidence handling, and exact approval of the one-request USD 0.006000000 cap and observation window.

## 6. Supersession record

- Original seven-day approval: PR #33, merge `d7dd31b16d343095f76287e2e4e2d839d9240249`.
- Superseding owner instruction: 12 December 2026 (SAST), in the current conversation.
- Current approved window: 3 days.
- Current derived exposure reserve: USD 0.030000000.
- Unchanged policy safeguards: 24-hour freshness, original 168-hour policy validity, protected holds and residual-risk acknowledgement.

See [canonical delayed-posting policy](M6-G-LA01-OWNER-R02-delayed-posting-policy.md) and [owner decision register](../release/owner-decision-register.md).
