# M6 live voice acceptance

| Gate                                        | Result                   | Required evidence                                                                                                                              |
| ------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| M1-LA-001 concurrent active Relay sessions  | Pending                  | Two independently admitted and consented call sessions with overlapping active intervals, separately scoped transcripts and discovery records. |
| M1-LA-002 caller-perceived response latency | Pending, zero M6 samples | Speech-end to first audible response, per-turn results, median, nearest-rank P95 and interruptions.                                            |
| M1-LA-004 silence closure                   | Pending                  | Provider termination and durable silence closure, preserved eligible evidence and one terminal outcome without duplicate generation.           |

For each run, record the exact SHA, deployment ID, runtime limit, model and prompt version, conditions, synthetic caller aliases and cumulative cost. Use hashed provider call and Relay references, scoped interview references, activation and completion timestamps, consent decisions, turn counts, discovery revisions and terminal cause. Record the overlap and the SQL check for cross-session references. Report each caller-side latency sample, measurement conditions, valid sample and call counts, exclusions, min, max and the median and P95.

M1-LA-003 preserves the narrow exact-charge and promotional-credit exception. M1-LA-005 preserves the existing route. Historical backend timings and sequential calls remain in the [M1 acceptance report](M1-LA-R01-final-live-acceptance.md). Follow the [M6 operator runbook](../runbooks/m6-live-acceptance.md).
