# M6 real-model discovery evaluation

The model metadata check confirmed availability of `gpt-4.1-mini-2025-04-14` with the existing operator configuration. The operator key cannot read organization costs. The owner reported USD 0.001 for the Handovr-only key from 2026-12-08 at 00:00 UTC, checked 2026-12-09 at 14:40 UTC, leaving USD 0.249 of the acceptance allowance at that timestamp. No real-model evaluation has run.

Use the production discovery adapter with bounded synthetic turns and the deterministic application path. Cover the complete process, vague answer, hidden exception, missing approval, contradictory durations, unsupported business rule, consent and scope, and explicit termination. Include supplier onboarding, expense approval and incident management. Preserve the existing gold cases and prompt identifier. [Evaluation specification](../../specs/05-discovery-evaluation.md) · [Historical harness](../runbooks/m2-discovery-evaluations.md)

For every proposed claim record its gold reference, statement, exact SME turns, semantic match, preservation of condition, negation, quantities and units, direct or inferred classification, human verdict and mismatch reason. Record unmatched gold references and duplicate proposals. Judge structural provenance and semantic support independently. Match gaps and contradictions to gold instances and review each eligible question against annotated intent.

| Metric                              |            Target | M6 result |
| ----------------------------------- | ----------------: | --------- |
| Claim precision                     |              ≥90% | Pending   |
| Claim recall                        |              ≥80% | Pending   |
| Provenance validity                 |              100% | Pending   |
| Gap recall and contradiction recall |         ≥80% each | Pending   |
| Gap and contradiction precision     | Report separately | Pending   |
| Question relevance                  |              ≥85% | Pending   |
| Deterministic security              |              100% | Pending   |

For each run report ID, exact SHA, model, prompt version, scenario, sample count, numerator and denominator, false positives and negatives, latency, token use, actual cost and limitations. Verify the cumulative allowance first. Keep the request count bounded and disable automatic paid retries.

## M6-B4 matched prompt evaluation

The two-fixture comparison is prepared offline. The first turns of supplier onboarding and expense approval use the accepted gold annotations and the existing human rubric. No comparison provider requests were made here. Full M6-D quality acceptance remains pending. [M6-B4 evidence](M6-B4-schema-preserving-prompt-compaction.md) · [Operator procedure](../runbooks/m6-prompt-compaction-evaluation.md)

## M6-B timeout follow-up

Run 3 produced one local timeout with unknown provider completion and token usage. This attempt supplies no quality or latency acceptance sample. Current remaining allowance requires fresh owner verification. The proposed separate diagnostic is limited to one synthetic request without a telephone call or retry. [M6-B findings](M6-B-discovery-timeout-investigation.md) · [Diagnostic procedure](../runbooks/m6-discovery-latency-diagnostics.md)

## M6-B-LA01 standalone measurement

The separately authorized first synthetic supplier-onboarding turn returned a schema-valid proposal in 15,028.007 ms. The run checked response validity and captured one provider timing sample. Human-adjudicated claim precision, recall and relevance remain pending. [LA01 evidence](M6-B-LA01-openai-discovery-diagnostic.md)

## M6-B2 candidate evaluation

M6-B2 prepared the Luna discovery profile for one separately authorized comparison using LA01's original synthetic input and output ceiling. [Model-profile evaluation plan](../runbooks/m6-model-profile-evaluation.md)

## M6-B2-LA01 screening outcome

The one Luna supplier-onboarding request established exact model identity and strict-schema compatibility for that fixture. Its 11.768-second response exceeded the 6.5-second production reference. The proposed next decision is a focused latency investigation. The eight-request quality evaluation still requires separate authorization and human adjudication. [Screening evidence](M6-B2-LA01-luna-discovery-screening.md)

## M6-B3-LA01 streaming diagnostic

The single streaming run confirmed exact Luna identity, a valid strict proposal, clean stream closure and a valid usage receipt on the first synthetic supplier-onboarding turn. It completed in 7.257 seconds. Pricing attribution, repeatability and human-adjudicated quality remain open. [Controlled streaming probe](M6-B3-LA01-luna-streaming-probe.md)

## M6-D evaluation readiness

M6-D verifies the pinned two-profile discovery envelopes and both zero-invocation controls. The A1 restricted record is available for human adjudication. Real-model discovery quality remains pending. [M6-D readiness record](M6-D-real-model-quality-and-release-readiness.md) · [Adjudication worksheets](../runbooks/m6-d-human-adjudication.md)

## M6-G Nano candidate preparation

The offline manifest adds the pinned GPT-5.4 Nano discovery envelope to the eight existing eligible turns. The two zero-invocation controls and the accepted rubric still apply. Nano is evaluation-only and excluded from live diagnostic admission. The future one-request M6-G-LA01 screen requires separate source review, financial reconciliation and owner authorization. Production model selection and human-adjudicated quality remain pending. [M6-G acceptance report](M6-G-nano-discovery-candidate-preparation.md)
