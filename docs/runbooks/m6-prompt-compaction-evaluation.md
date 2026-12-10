# M6-B4 prompt compaction evaluation

## Offline verification and future request order

Run these commands in the reviewed checkout. They compare the serialized requests and print byte counts and optional locally cached tokenizer estimates. They make zero provider submissions.

```powershell
pnpm --filter @handovr/api discovery:envelope --profile openai-6-luna-discovery-v1 --stream --prompt control --scenario complete-process --turn 1
pnpm --filter @handovr/api discovery:envelope --profile openai-6-luna-discovery-v1 --stream --prompt compact --scenario complete-process --turn 1
pnpm --filter @handovr/api discovery:envelope --profile openai-6-luna-discovery-v1 --stream --prompt compact --scenario expense-approval --turn 1
pnpm --filter @handovr/api discovery:envelope --profile openai-6-luna-discovery-v1 --stream --prompt control --scenario expense-approval --turn 1
pnpm --filter @handovr/api discovery:compaction
```

| Slot | Scenario           | Turn | Prompt    | Mode      | Max requests |
| ---- | ------------------ | ---: | --------- | --------- | -----------: |
| A1   | `complete-process` |    1 | `control` | Streaming |            1 |
| A2   | `complete-process` |    1 | `compact` | Streaming |            1 |
| B1   | `expense-approval` |    1 | `compact` | Streaming |            1 |
| B2   | `expense-approval` |    1 | `control` | Streaming |            1 |

Supplier onboarding preserves comparability with the historical process and control facts. Expense approval brings in missing receipts, manager approval and Finance validation. The pinned rubric is `m2-discovery-fixtures-v1` and the LF-normalized gold file SHA-256 is `f5197638bc060f782b5663f65f48dce56f4cdd45d5468cc581c64b3a706865ed`. The operator diagnostic verifies the exact serialized context for either allowed first turn. Reversing pair B reduces simple order bias. Provider load, network variability, cache behavior, order, routing, generation and timing may still differ. [Pinned annotations](../../evaluations/fixtures/eight-scenarios.json)

## Future authorization

1. Verify successful main CI and CI for the clean exact source SHA. Use the same checkout, runtime configuration and OpenAI project for all four slots. Confirm exact model access using a non-chargeable metadata check.
2. Refresh posted Handovr-only expenditure with its observation time and data cutoff, retain unresolved reserves and verify the effective service tier, cache policy, current rates, regional processing and padded 10,000-input-token allowance. The output ceiling is 2,200 tokens including reasoning. Check the reserved four-request increment against the cumulative USD 0.25 OpenAI ceiling. The separate Twilio ceiling is USD 2. [Cost assumptions and historical ledger](../acceptance/M6-B4-schema-preserving-prompt-compaction.md#expenditure)
3. Obtain explicit owner authorization for the named slots, their order, review retention and maximum expenditure. Use the same retention setting for both prompts in each pair. Run the separately authorized slot outside CI and supply the project key via the operator environment. A configured key alone leaves the command offline.
4. Run only the next authorized slot below. Refresh `$verifiedRemainingUsd` and `$verifiedEstimateUsd` for that slot. The block shows commands for a plan with explicitly authorized review retention. Omit `--retain-quality-record` for an approved plan without retention.
5. Record the slot outcome and reconcile each receipt. Each slot permits at most one transport submission, with a 20-second provider diagnostic window, zero automatic retries and zero fallback. Stop the remaining plan on nonzero exit, uncertain provider outcome, missing required record, or pricing confidence other than `reported_compatible_rates`. Keep the validated receipt and applicable reserve. Reconcile with the owner and obtain an explicit continuation decision before the next slot. A storage write failure consumes the slot if a submission occurred. Unused slots do not authorize replay. The four-request maximum is an operator authorization boundary across separate commands.

```powershell
# M6-B4-LA01. Select one line at a time after authorization and reconciliation.
pnpm --filter @handovr/api discovery:envelope --profile openai-6-luna-discovery-v1 --stream --prompt control --scenario complete-process --turn 1 --execute-live --confirm-owner-approval --confirm-usage-reconciled --remaining-usd $verifiedRemainingUsd --verified-estimate-usd $verifiedEstimateUsd --retain-quality-record
pnpm --filter @handovr/api discovery:envelope --profile openai-6-luna-discovery-v1 --stream --prompt compact --scenario complete-process --turn 1 --execute-live --confirm-owner-approval --confirm-usage-reconciled --remaining-usd $verifiedRemainingUsd --verified-estimate-usd $verifiedEstimateUsd --retain-quality-record
pnpm --filter @handovr/api discovery:envelope --profile openai-6-luna-discovery-v1 --stream --prompt compact --scenario expense-approval --turn 1 --execute-live --confirm-owner-approval --confirm-usage-reconciled --remaining-usd $verifiedRemainingUsd --verified-estimate-usd $verifiedEstimateUsd --retain-quality-record
pnpm --filter @handovr/api discovery:envelope --profile openai-6-luna-discovery-v1 --stream --prompt control --scenario expense-approval --turn 1 --execute-live --confirm-owner-approval --confirm-usage-reconciled --remaining-usd $verifiedRemainingUsd --verified-estimate-usd $verifiedEstimateUsd --retain-quality-record
```

| Slot | Run ID | Transport submissions | Exit and retention outcome | Pricing confidence / reserve | Continuation approval |
| ---- | ------ | --------------------- | -------------------------- | ---------------------------- | --------------------- |
| A1   |        |                       |                            |                              |                       |
| A2   |        |                       |                            |                              |                       |
| B1   |        |                       |                            |                              |                       |
| B2   |        |                       |                            |                              |                       |

Both prompts use the same `gpt-6-luna` profile `openai-6-luna-discovery-v1`, context, role, strict schema, `reasoning.effort=none`, `store=false`, empty tools, streaming configuration and output ceiling. Only `instructions` changes inside a matched request. Prompt identity is diagnostic metadata. There is no requested override for tier or caching.

## Restricted quality evidence

Explicit retention writes one run-ID JSON file to the fixed, Git-ignored `.m6-evaluation-records/` directory in the reviewed checkout. The storage check runs before transport entry under the diagnostic deadline. On Windows, a bounded OS inspection checks the directory's protected DACL and effective operator SID. Grants can name only that operator, LocalSystem and Builtin Administrators. The operator needs full control for the directory and its children. A new directory receives this protected ACL at creation. The runner leaves existing permissions intact. On Unix-like systems it checks actual effective-owner access and modes `0700` for the directory and `0600` for the file. Canonical-path and filesystem checks reject links and redirection, with additional fixed-drive and reparse-point checks on Windows. Git exclusion controls publication separately from filesystem access.

Before opening a file, the runner checks the directory again. It opens by run ID with exclusive creation, checks the opened file and path before writing, then checks again before reporting success. If preflight returns `preflight_failed`, use its bounded explanation to arrange operator-approved correction before any future authorized attempt. A `write_failed` report preserves the redacted receipt and actual submission count. Leave any empty or incomplete file for the operator to reconcile. The checks assume a trusted local checkout and cannot eliminate every race against a privileged or concurrently modifying local process.

The record contains the clean source SHA, pinned fixture identity, prompt version, model profile, schema-validated proposal, synthetic evidence references, deterministic application result, selected question and blank human rubric fields. Terminal stream integrity, exact model identity, usage admission and strict schema validation precede evaluation. The existing graph applies the proposal using the isolated synthetic repository. A domain rejection is recorded as such. The application uses the validated proposal as a scripted result. [R01 verification evidence](../acceptance/M6-B4-R01-restricted-evaluation-records-and-pricing-attribution-integrity.md)

Keep the local files outside ordinary Git tracking. Inspect and redact before sharing a summary and delete the local records once they are no longer needed. Diagnostic stdout carries redacted receipts and bounded measurements. Raw envelopes, SSE events, reasoning, credentials, billing identifiers and provider error text are excluded. An unresolved price remains unknown while validated token counts stay available. A missing or null tier can retain a historical default-rate estimate with confidence `assumed_default_rates`. Both this confidence and `unresolved` stop the comparative plan. An explicit compatible returned tier can support a conditional profile-rate estimate. Actual posted expenditure is reconciled separately.

A human reviews each response against the same independent gold annotations. Each `gold:n` record reference is a one-based index in that scenario's claim array. Judge semantic support and provenance separately, preserve conditions, exceptions, quantities, units, negation, uncertainty and direct versus inferred classification. Identify unsupported or duplicate assertions, missing consequential facts and any difference in the question. Record proposed and gold IDs, verdict and mismatch rationale. Compare only first-turn gold. Later-turn evidence is outside the matched response. [Evaluation specification](../../specs/05-discovery-evaluation.md)

| Metric                 | Target | Numerator / denominator                                  |
| ---------------------- | -----: | -------------------------------------------------------- |
| Claim precision        |   ≥90% | Supported nonduplicate proposals / proposed claims       |
| Claim recall           |   ≥80% | Recovered consequential gold claims / applicable gold    |
| Provenance validity    |   100% | Claims with valid source references / proposed claims    |
| Gap recall             |   ≥80% | Recovered gold gaps / applicable gold gaps               |
| Contradiction recall   |   ≥80% | Recovered gold relationships / applicable gold relations |
| Question relevance     |   ≥85% | Relevant selections / annotated question opportunities   |
| Deterministic security |   100% | Passed controls / applicable controls run                |

Report numerator and denominator, and N/A for a zero denominator, including gold gap and contradiction recall for these first turns. Record gap and contradiction precision where applicable. The two matched pairs cannot establish statistical significance or full M6-D quality. Reject material quality loss, including unsupported generalization, altered caller control, lost qualifiers and worse question selection.

## Future comparative receipt

Record request preparation, actual transport entry, submission to headers and first nonempty text, first-to-final and first-to-terminal, terminal to clean closure, metadata validation, strict validation and overall latency. Preserve missing-stage uncertainty. First JSON text records stream progress. Caller-perceived timing requires a meaningful audible reply.

| Slot | Complete ms | First text ms | First-to-final ms | Input tokens | Output tokens | Outcome |
| ---- | ----------- | ------------- | ----------------- | ------------ | ------------- | ------- |
| A1   |             |               |                   |              |               |         |
| A2   |             |               |                   |              |               |         |
| B1   |             |               |                   |              |               |         |
| B2   |             |               |                   |              |               |         |

| Slot | Supported claims | Gold recovered | Unsupported / omitted | Provenance | Question |
| ---- | ---------------- | -------------- | --------------------- | ---------- | -------- |
| A1   |                  |                |                       |            |          |
| A2   |                  |                |                       |            |          |
| B1   |                  |                |                       |            |          |
| B2   |                  |                |                       |            |          |

| Slot | Model identity | Usage receipt | Pricing attribution and reasons | Estimated USD |
| ---- | -------------- | ------------- | ------------------------------- | ------------- |
| A1   |                |               |                                 |               |
| A2   |                |               |                                 |               |
| B1   |                |               |                                 |               |
| B2   |                |               |                                 |               |

Include cached input and reasoning counts when validated, validated serialized proposal bytes, number of gaps, contradictions, coverage updates and source references, and the question outcome. For each pair report absolute and percentage output-token reduction where known, pre-text, first-to-final and complete elapsed differences and semantic quality deltas. Local byte or token estimates supply no evidence of billed output. Previous non-streaming timings provide historical context. [Decision criteria](../acceptance/M6-B4-schema-preserving-prompt-compaction.md#architecture-decision)
