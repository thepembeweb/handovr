# Discovery, evidence and evaluation
HND-EVAL-001 | Proposed | 2026-12-08

Use generic Business Process Discovery profile, supplier onboarding synthetic golden scenario, plus expense approval and incident management transfer tests. A caller reveals SAP duplicate checks, finance verification, emergency exception, dual approval, 30-day expiry and unknown enforcement. Gold annotations define exact supported claims, expected gaps, contradiction pairs and acceptable question intents; no hardcoded supplier logic.

## Deterministic coverage
Weights in spec 01 total 100. States unexplored=0, partial=0.5, addressed=1; N/A removed from numerator and denominator only with explicit evidence and reviewer-visible reason; if all N/A coverage undefined and cannot close by threshold. Model proposes state changes with evidence; server validates and calculates weighted mean. 80% target is discovery progress, never correctness or a reason to override stop. Critical unresolved contradictions/gaps remain visible regardless of score.

## Evidence rules
Every asserted claim references one or more persisted final source turns within same project/interview. Keep uncertainty, negation, quantities, units and conditions. Mark inferred content distinctly; do not present inferred order as confirmed. Contradiction is a potential conflict, not automatic truth resolution. User corrections create versioned claims and supersession links. Approve/edit/reject/request clarification with reviewer/time/revision; edits invalidate dependent artifacts and approval. Every rule, process node/edge and graph relation references claim IDs or is explicitly unknown/inferred. No executable rules. Generated documents render safe Markdown; Mermaid/graph data validated and escaped.

## Evaluations
Eight annotated cases: complete process, vague answer, hidden exception, missing approval, contradictory durations, unsupported rule, consent/scope, explicit termination. Additional fault cases: interruption, duplicate provider callback, stale response, model timeout, invalid source ID, concurrent review and job retries. Evaluate generic transfer cases separately.
- Claim precision >=90%, recall >=80%; match to gold with documented rubric and human adjudication.
- Provenance validity 100% (referential check; semantic support separately scored).
- Gap and contradiction recall >=80% each; report precision too.
- Question relevance >=85% by annotated intent/rubric.
- Artifact faithfulness >=90% by claim-level support rubric.
- Deterministic security cases 100% pass.
- Voice median <=2s/p95 <=4s measured and sample size disclosed; artifact generation <=120s target; two concurrent calls.
Record fixtures, model/version, prompt version, run ID, sample counts, numerator/denominator, failures, latency distribution, spend and limitations. No metric claims before actual runs. Use exact-head reports and distinguish simulated from real call tests.

For replacement models, preserve the LA01 representative input and separate one-request compatibility screening from human-adjudicated quality and deployed caller-perceived timing. [M6-B2 evaluation procedure](../docs/runbooks/m6-model-profile-evaluation.md)

## Acceptance path
Create project -> invite -> real inbound verified call and consent -> adaptive discovery with exception -> close -> durable job -> four artifacts plus transcript/gaps -> click claim evidence -> reviewer edit -> stale marker -> regenerate -> trace. Test negative authorization and deletion. Demo only synthetic content. 


## Infrastructure decision amendment — 2026-12-08
See [06 Infrastructure decisions](06-infrastructure-decisions.md) for the controlling Neon/Vercel architecture and owner-confirmed provisioning status. Interview duration targets are conditional on M1 verified function limits; no permanent worker or in-memory authoritative state on Vercel. No provider deployment or end-to-end call acceptance is implied.
