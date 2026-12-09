# Run the M2 discovery evaluation

```powershell
pnpm --silent discovery:evaluate
```

The JSON report identifies its run, fixture version, prompt version and scripted model version. It returns failures by case and exits nonzero on a mismatch. Local elapsed times cover the simulated operation and are reported with nearest-rank median, p95 and sample count. Provider cost for this fixture run is zero. For an exact-head report, run against the requested commit and record its SHA with the output.

## Annotation and scoring

The [gold annotations](../../evaluations/fixtures/eight-scenarios.json) describe eight primary cases and two separate transfer cases. Claims contain a type, statement and 1-based supporting answer ordinal. Gaps contain a dimension, description and expected final state. Contradictions name both competing statements. Turn annotations record acceptable question intents and expected continuation, closure or failure. The [scripted proposals](../../packages/discovery/tests/evaluation/scripted-model.ts) and the gold expectations are separate inputs.

| Metric                                       | Numerator                                              | Denominator                                      | Target for real quality      |
| -------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------ | ---------------------------- |
| Claim precision                              | Matched claim records                                  | Observed claims                                  | 90%                          |
| Claim recall                                 | Matched claim records                                  | Gold claims                                      | 80%                          |
| Referential provenance                       | Scoped eligible evidence links for each counted claim  | Observed claims                                  | 100%                         |
| Gap precision and recall                     | Matched gaps, including final state                    | Observed or gold gaps                            | Report precision, 80% recall |
| Potential contradiction precision and recall | Matched open claim sets                                | Observed or gold sets                            | Report precision, 80% recall |
| Question relevance                           | Observed questions with an annotated acceptable intent | Annotated question turns or unexpected questions | 85%                          |
| Deterministic security                       | Checks matching the expected boundary behavior         | Annotated checks                                 | 100%                         |

Text matching normalizes case, Unicode and whitespace. One observed record can match one gold record. Claim matching also uses the exact type and sorted citation ordinals. Contradiction matching ignores pair order. Aggregate reports sum numerators and denominators by group. A zero denominator yields `null` as the rate. Harness tests exercise duplicates, absent answers, unmatched claims and explicit failure visibility.

## M2-R01 checks

The report includes a separate remediation group from [seven additive annotations](../../evaluations/fixtures/m2-r01.json). The original primary and transfer annotations remain available unchanged. A target check covers a target key, attempt ordinal or required grounded wording as annotated. A completeness check confirms the expected disposition, unresolved counts where specified, and the completion carried into the simulated closure. Selected turns also assert actual scripted model invocations. These checks measure deterministic behavior. Human semantic support, OpenAI performance and caller-perceived latency remain separate gates.

## M2-R02 checks

The seven [M2-R02 annotations](../../evaluations/fixtures/m2-r02.json) assert caller-control outcomes, contextual qualification and exact model invocation counts. Two historical R01-002 questions explicitly use simulated confirmed delivery so their positive contextual claims continue to exercise eligible fragments. The interrupted exchange keeps its original clarification expectation.

## Quality evaluation gate

Scripted matches measure graph and harness regression. They cannot measure OpenAI extraction quality or caller-perceived latency. For a separately authorized real evaluation, keep the gold outside the provider input, record prompt/model snapshot, fixture version, head SHA, samples, latency, and observed or estimated spend. Adjudicators should examine source turns and conditions, units, uncertainty and negation. Paraphrases require a semantic match rubric. Review each apparent unsupported claim or contradiction and resolve annotator disagreements before publishing precision or recall. An eligible source reference can coexist with a semantically unsupported claim.

Report transfer results separately. Mark unanswered or failed turns in the denominator wherever a gold output exists. Future M4/M6 evaluation covers artifact faithfulness with a 90% source-support target. Real OpenAI extraction, human-adjudicated semantic support, and caller-perceived latency remain unmeasured.
