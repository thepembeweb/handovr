# M6-D human adjudication worksheets

Fill these worksheets in approved operator-local restricted storage. Keep validated proposals and exact synthetic source references there. Publish only a reviewed, redacted aggregate. Record an unresolved issue where the evidence is missing or disputed. The reviewer writes the semantic verdict and its reason.

## Run header

| Field        | Value to record                                                                                                                                                        |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run identity | Run ID, workload, exact immutable source SHA, attempt number and maximum authorized count                                                                              |
| Evidence     | Fixture ID, ordinal, gold version and digest, restricted record digest, exact project/interview and scoped eligible turns or artifact batch/version IDs                |
| Model        | Configured profile, requested exact ID and returned ID/status, prompt version, transport, effective tier and region, configured reasoning and output cap               |
| Execution    | Started/completed timestamps, cancellation or failure, receipt status and token counts, pricing confidence, observed charge status and wall-clock measurement boundary |
| Review       | Authorized reviewer identity and role, adjudication timestamp in UTC, second reviewer and resolution if required                                                       |
| Decision     | Pending, accepted or failed, applicable threshold results and rationale, missing observations, explicit exclusions and denominator rules                               |

## Discovery

Use the manifest row to anchor the source, and use gold only during review. Give each observed claim one row and each unmatched consequential gold claim an omission row. Record gold scenario, turn and ordinal. Use one-to-one matches, check exact scope and source turns, and score referential validity independently of meaning. Keep a failed or unanswered evaluated turn in the appropriate denominator when it had gold expectations. An unexecuted eligible turn has missing observations, with scores unavailable. A measured denominator of zero has a null rate. A supported paraphrase can pass after human adjudication. A duplicate may add to observed claims without adding a match. Record exclusions and disputed matches before publishing.

| Scope                     | Fields for each worksheet row                                                                                                                                                                                                                                                                                                           |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Proposed or omitted claim | Proposal ordinal/reference, gold ID, claim type and direct/inferred classification, exact SME turn reference, eligible scope, semantic support, condition, exception, actor/authority, quantity, unit, negation, uncertainty, duplicate-of reference, missing-evidence or false-positive/false-negative flag, disposition and rationale |
| Gap                       | Proposed and gold gap IDs, dimension, status, applicable source turns and unknown, disposition, omitted/extra/duplicate and rationale                                                                                                                                                                                                   |
| Contradiction             | Proposed pair, gold pair, both exact sources, conflict and qualification retained, unsupported resolution or omission, disposition and rationale                                                                                                                                                                                        |
| Question                  | Turn and selected intent, allowed gold intent(s), relevant prior question and answer evidence, appropriate new information, omission or repeat, disposition and rationale                                                                                                                                                               |
| Security                  | Scoped check ID, expectation and observation, agency/consent/termination boundary, model invocations and evidence committed, result and exception reason                                                                                                                                                                                |

| Metric                  | Numerator                                 | Denominator                                                   | Target |
| ----------------------- | ----------------------------------------- | ------------------------------------------------------------- | -----: |
| Claim precision         | Unique adjudicated matches                | Observed claim records                                        |   ≥90% |
| Claim recall            | Recovered adjudicated gold claims         | Eligible gold claim records                                   |   ≥80% |
| Provenance validity     | Observed claims with all references valid | Observed claims                                               |   100% |
| Gap recall              | Matched gold gaps                         | Eligible gold gaps                                            |   ≥80% |
| Gap precision           | Matched observed gaps                     | Observed gaps                                                 | Report |
| Contradiction recall    | Matched gold pairs                        | Eligible gold pairs                                           |   ≥80% |
| Contradiction precision | Matched observed pairs                    | Observed pairs                                                | Report |
| Question relevance      | Relevant questions                        | Gold question opportunities and unexpected observed questions |   ≥85% |
| Deterministic security  | Passing required checks                   | Required checks exercised                                     |   100% |

For each metric enter numerator, denominator, computed rate, false positives, false negatives, duplicates, missing evidence, exclusions and disputed matches. Include the individual row references and record unresolved disputes separately. Aggregate by summing counts and disclose primary versus transfer cases. [Accepted discovery rubric](m2-discovery-evaluations.md) · [Evaluation specification](../../specs/05-discovery-evaluation.md)

### A1 restricted record

Run `cdf26f32-da84-4d6b-a977-5890aba05d3c` at `13b60a23db734f988218672d914f2ffa0eb8c1fc`. The verified record digest is `c3b2fd80a7eb6c8fadc5fafc4bae7bc6db5780e7aa9466e43924f9b7efd3dd04`. Use `complete-process` turn 1, `m2-discovery-fixtures-v1` and the primary fixture digest from the [readiness record](../acceptance/M6-D-real-model-quality-and-release-readiness.md#discovery-evaluation-matrix). The approved file stays in the operator's ignored store. Its reviewer fields are empty.

| Restricted proposal row | Gold review lead from keyword overlap | Structural observation                                         | Human decision to record                                                                     |
| ----------------------- | ------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1                       | `gold:1`                              | Fact, scoped source                                            | Semantic support, exact polarity and classification                                          |
| 2                       | `gold:2`                              | Process step, scoped source                                    | Confirm required form contents and actor                                                     |
| 3                       | `gold:3`                              | Process step, scoped source. Gold classifies this as a control | Check Finance, SAP, duplicate check and classification                                       |
| 4                       | `gold:4`                              | Process step, scoped source                                    | Check ordering and who verifies bank details                                                 |
| 5                       | `gold:4`                              | Process step, scoped source                                    | Check whether it splits the same gold fact, duplicates it, or introduces unsupported content |

Exact normalized statements did not duplicate one another. Check semantic duplicates, unsupported propositions and omitted gold facts after one-to-one matching. A keyword lead is only a reference to inspect. Check conditions, exceptions, negation, units and uncertainty against the scoped turn and mark explicit N/A with a reason. The retained application applied five gaps, no contradiction and selected `resolve_gap`. Assess each gap and the selected question against the pinned gold intent and flag any omitted or unwarranted item. The only counted A1 result here is referential validity, 5/5. Precision, recall, exclusions, disputed matches and reviewer sign-off remain pending. [A1 evidence and stop](../acceptance/M6-B4-LA01-controlled-prompt-compactness-comparison.md)

## Artifacts

Use the supplier fixture and the protected durable worker, with run header fields for admission, lease, attempt, qualified source revision and first confirmed committed publication. Record one row per substantive assertion, condition, relationship or expected omitted unit. When comparing initial and regenerated versions, score each against its own frozen source. Record old version ID, replacement ID, changed review decision/revision and whether historical evidence was preserved.

| Artifact kind        | Units and source checks                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Knowledge document   | Sentences or bounded claims grouped by section. Preserve statements, actor, applicability, limits and explicit unknowns. |
| Business rules       | Trigger, conditions, exception, action, both approval roles, quantities, units, negation and expiry.                     |
| Process workflow     | Evidence-supported node and edge assertions, order, conditional branches and appropriately marked inferred order.        |
| Knowledge graph      | Entity and relationship assertions, direction, qualifiers, applicability and exact claim revisions.                      |
| Knowledge gap report | Unresolved ownership, severity and status, contradictory source pairs and preserved uncertainty.                         |
| Interview summary    | Fact-level summary and complete ordered transcript projection, roles, eligible turn IDs and source integrity.            |

For each row record artifact kind/ID/version/path, exact claim ID/revision and review state, exact SME source-turn IDs, unit class, support category, amount/unit, condition/exception, authority, unknown/inferred status, omitted or disputed flag and authorized reviewer rationale. Use supported, partially supported, unsupported, contradicted, appropriately unknown or appropriately inferred. Count supported authoritative factual assertions and relations over all presented factual units. Report omissions, partially supported items, unknowns and inferences separately, retaining exclusions with a reason. Unsupported authoritative content and fabricated sources block the run.

| Gate                           | Measurement                                                                                                    | Target |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------- | -----: |
| Human-adjudicated faithfulness | Supported factual units / factual units presented                                                              |   ≥90% |
| Provenance                     | Valid scoped exact-revision source references / references inspected                                           |   100% |
| Required outputs               | Required independently readable kinds / six                                                                    |   100% |
| Deterministic security         | Passing configured checks / required checks exercised                                                          |   100% |
| Publication                    | Admission through confirmed durable batch commit, with median, nearest-rank P95 and maximum when samples exist | ≤120 s |

Record attempted and confirmed jobs, unsupported-output rejection, atomicity, uncertain commits, failures, historical version checks, cancellation and deadline outcomes. For unavailable or unexecuted observations enter pending and null metrics. Include the model invocation count and billed tokens separately from publication timing. [Artifact evaluation](m4-artifact-evaluation.md) · [Publication deadline](../acceptance/M4-R01-V01-publication-deadline-verification.md) · [Artifact acceptance](../acceptance/M6-artifact-faithfulness.md)
