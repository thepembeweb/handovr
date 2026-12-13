# M6 model-profile evaluation

## Offline verification

The M6-B4 Luna comparison uses the same profile with an operator-only prompt variant. Its comparison and restricted review have separate authorization from model release and deployment. [M6-B4 procedure](m6-prompt-compaction-evaluation.md)

Use the R01 confidence field to distinguish a compatible provider-reported tier from a default-rate assumption. The comparative plan stops on assumed or unresolved confidence while retaining valid token counts and existing estimates. [Pricing evidence policy](../acceptance/M6-B4-R01-restricted-evaluation-records-and-pricing-attribution-integrity.md#pricing-evidence)

Run the legacy and candidate envelopes from the worktree under review.

```powershell
pnpm --filter @handovr/api discovery:envelope
pnpm --filter @handovr/api discovery:envelope --profile openai-6-luna-discovery-v1
pnpm --filter @handovr/api discovery:envelope --profile openai-5.4-nano-discovery-v1
pnpm --filter @handovr/api discovery:quality-manifest
pnpm --filter @handovr/api exec vitest run tests/model-profiles.test.ts tests/discovery-model.test.ts tests/artifact-generation.test.ts
```

The three envelope commands run offline by default, including when a key is set. They use the first `complete-process` supplier-onboarding turn from LA01, the same `business-process-analysis-v3` prompt and the 2,200-token output ceiling. The legacy, Luna and Nano envelopes are 7,849, 7,866 and 7,879 bytes. The bodies differ by model ID and the `none` reasoning option shared by Luna and Nano. The argument-free quality manifest fingerprints the three envelopes per eligible turn. Scripted compatibility tests use synthetic Responses envelopes and scoped domain fixtures. These checks make zero provider submissions.

Discovery and artifact profile settings are independent. Unset selectors retain legacy behavior. To select a candidate for a separately authorized durable evaluation, unset `OPENAI_MODEL`, use `VOICE_DISCOVERY_MODE=durable` and set the intended `OPENAI_DISCOVERY_PROFILE` or `OPENAI_ARTIFACT_PROFILE`. The initial candidate IDs are `openai-6-luna-discovery-v1` and `openai-6-luna-artifact-v1`. The legacy IDs are `openai-4.1-mini-discovery-v1` and `openai-4.1-mini-artifact-v1`. `OPENAI_MODEL=gpt-4.1-mini-2025-04-14` remains compatible with existing M1 and explicit legacy profiles.

Run the release check with the date since which official lifecycle evidence must have been checked. The command is credential-free and expects both workload profiles to cover February 17, 2027. Recheck the official catalog and update the reviewed registry records when they are older than the required observation date. Exit status 1 indicates the configured profiles fail readiness or configuration validation. Evaluation-only profiles require an owner-approved subsequent source change after measured evidence.

```powershell
pnpm --filter @handovr/api model:readiness --verified-since 2026-12-09
```

Nano is discovery-only and evaluation-only. Its selector remains available for offline configuration. Production voice rejects every evaluation-only profile, and paid diagnostic admission remains disabled for Nano in the current source. M6-G-LA01 specifies a separately reviewed one-request screen and requires owner authorization and financial reconciliation. The Luna procedure below retains its historical scope. [M6-G preparation and future screening plan](../acceptance/M6-G-nano-discovery-candidate-preparation.md#future-m6-g-la01-representative-screen)

### Offline release-model pilot

The owner approved preparing the GPT-5.4 mini discovery and GPT-6 Luna artifact candidates and a USD 0.051000000 ceiling on 12 December 2026 SAST. Both profiles remain evaluation-only. Durable voice startup rejects either pilot profile, and the adapters require explicit scripted transport for offline fixtures. The approval covers offline preparation. Paid execution requires separately authorized, independently reviewed evidence for the exact source, serialized requests, token ceilings, ledger, rates, operator and observation window. The baseline seal and Nano screen are deferred until after release.

| Workload           | Synthetic fixture                                               | Profile                                                    | Input / output ceiling | Standard estimate |         Reserve |
| ------------------ | --------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------- | ----------------: | --------------: |
| Discovery          | Supplier `complete-process`, turn 1, production v3 prompt       | `openai-5.4-mini-discovery-v1` (`gpt-5.4-mini-2026-03-17`) | 5,000 / 2,200          |   USD 0.013650000 | USD 0.016000000 |
| Artifact synthesis | Synthetic supplier `complete-process`, `knowledge-artifacts-v2` | `openai-6-luna-artifact-v1` (`gpt-6-luna`)                 | 110,000 / 8,000        |   USD 0.015000000 | USD 0.035000000 |

The estimate uses full uncached Standard input and all permitted output tokens. Discovery rates are USD 0.75 input and USD 4.50 output per million. Artifact rates are USD 0.10 input and USD 0.50 output per million. Both requests use nonstreaming Responses, strict structured output, reasoning `none`, `store: false`, zero tools and `service_tier: "default"`. The Luna artifact request uses `prompt_cache_options: { "mode": "explicit" }` with no breakpoints. The receipt must show matching model identity, a complete usage record within the slot limits, and reported Standard pricing. Luna additionally requires verified zero cache writes and zero cache reads. Positive cache writes, unknown cost, and ambiguous transport outcomes stop the plan. [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) · [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)

Run `pnpm --filter @handovr/api model:release-pilot` to print the fixture versions, exact envelope digests, byte lengths, proposed one-request limits and combined reserve. This command has zero provider transport. A local tokenizer estimate, when available, helps size fixtures. Provider framing and the exact-model input count still require independent verification. To check an already verified count against the offline plan, pass `--token-evidence PATH` with a local JSON object containing `discovery` and `artifact`, each with `requestSha256` and a positive integer `inputTokens`. The command rejects a mismatched envelope or a count above its slot ceiling. Preserve the evidence source for the later paid admission review.

The discovery pilot uses the 6.5-second production deadline. The artifact pilot uses one synthesis attempt and requires all six artifacts to commit within 120 seconds. Each slot permits one attempt and zero retries. Review the first discovery proposal against the existing gold fixture before considering the other seven discovery quality slots. Those slots, LA02, and any production profile selection require separate authorization. [Discovery and artifact adjudication](m6-d-human-adjudication.md)

### Authorized release-model pilot execution

The operator command is separate from the offline manifest and durable runtime. This implementation is preparation for independent review. The release-pilot preparation decision and the Nano policy provide no authority to run the operator command. Use the approved clean commit at the fetched `origin/main` tip on the named operator's host. The command refuses CI and hosting. [Operator entry point](../../apps/api/scripts/release-model-pilot-execute.mjs)

For a future authorized window, retain the original project Cost CSV, a separate signed independent reconciliation, and the written owner decision on the designated host. The approval record is `c9e2d561-e78a-4039-a34e-e4d0fa844d04.json` under the operator's protected `.m6-evaluation-records` directory. The independent reconciliation uses its own UUID JSON file and references the original `<archiveRef>.cost-export` bytes in the same directory. Bind the approval to the SHA-256 of `JSON.stringify` on the parsed reconciliation JSON. Reconciliation must account for the full ledger since 1 December 2026, preserve existing holds, deduct other commitments, and reserve the full USD 0.051. The runner validates the archived daily CSV against the approved project, organization, reporting period, and exact USD posted total. The observation must be in the final requested UTC day. The reconciled path requires a provider-confirmed posting cutoff at that observation. A gap requires separate written pilot owner approval and an explicit exposure reserve covering the entire unresolved interval. Blank export buckets do not establish posting completeness. Match the project, billing basis, exact envelope digests, count evidence, rates, review validity, and operator window in the approval. [Restricted record schemas](../../apps/api/scripts/release-model-pilot-approval.mjs)

After independent approval of the execution path and explicit owner authorization, run the discovery slot before the artifact slot. Supply the project key in `HANDOVR_RELEASE_PILOT_OPENAI_API_KEY` and the repository-scoped GitHub credential in `HANDOVR_RELEASE_PILOT_GITHUB_TOKEN`. The GitHub credential needs Contents write access to create a ref. Before approving execution, have the repository owner establish one active tag ruleset for the exact refs `refs/tags/handovr-release-pilot-v1-discovery` and `refs/tags/handovr-release-pilot-v1-artifact`. Restrict updates and deletions, omit creation restrictions for those two refs, and verify that the rule has no bypass actors. Record its ID, the exact GitHub `updated_at` timestamp as `rulesetUpdatedAtUtc`, and the independent protection review in the owner approval. Include all fractional digits returned by GitHub. The runner compares the exact revision instant across equivalent UTC and offset representations. Verify the no-bypass rule and confirm the same revision at or after the end of its UTC second. Record that observation as `protectionReviewedAtUtc` before the owner approves execution. The runner requires the reviewed revision before each claim and again before model transport, including when GitHub omits the bypass list for a Contents-scoped credential. A missing or changed revision blocks execution. Preserve any consumed tags and investigate protection changes before granting another approval. [GitHub ref creation](https://docs.github.com/en/rest/git/refs#create-a-reference) · [GitHub ruleset permissions](https://docs.github.com/en/rest/repos/rules#get-a-repository-ruleset)

Run each command at most once within the authorized window.

```powershell
pnpm --filter @handovr/api model:release-pilot:execute --execute discovery
pnpm --filter @handovr/api model:release-pilot:execute --execute artifact
```

The command writes a protected local record and then claims a fixed tag in the same private Handovr repository before provider entry. A conflict, unavailable authority, or uncertain GitHub response blocks transport. Once GitHub has created a tag, the slot stays consumed across operator changes, new approvals, checkouts, and Windows recovery. The runner rechecks approval, financial evidence, archived Cost rows and source after the shared claim. The artifact slot requires the accepted discovery result for the same plan. Each response must satisfy the approved model identity, exact input count, reported Standard billing and receipt checks. Discovery application and all-six-artifact batch persistence run against synthetic fixtures in the protected local store. Review the restricted proposal or batch using the existing rubric. A complete result requires the separate accepted terminal record. A timeout, missing receipt, failed application, canceled write or uncertain record stops execution and leaves the attempt consumed. Keep all holds and reconcile any unconfirmed spend. Preserve the fixed tags, their ruleset and the protected local evidence. A crash may leave the local report unavailable. The shared tag still prevents another submission. Reconcile spend and recover evidence before considering the next slot. [Adjudication](m6-d-human-adjudication.md)

### M6-G-LA01 snapshot reconciliation

PR #33 established the original policy at `d7dd31b16d343095f76287e2e4e2d839d9240249` on `2026-12-11T15:20:24Z`. Its 168-hour validity ends at `2026-12-18T15:20:24Z` UTC, exclusive. PR #38 established policy version `M6-G-LA01-OWNER-R02-3D` at `1963ea9317f6034afdad34dc9aa1455386650d77` on `2026-12-12T15:41:02Z`. The current exposure allowance is USD 0.010000000 per day for three days, with a USD 0.030000000 reserve. The 72-hour exposure horizon is measured from the independently sealed original reconciliation. Snapshot freshness remains 24 hours. Both authority merges must be ancestors of the exact clean approved source, and the separate screening approval must use the amended policy within the original validity. [Original policy](https://github.com/thepembeweb/handovr/pull/33) · [Amendment](https://github.com/thepembeweb/handovr/pull/38)

The named operator and independent observer verify the original Cost export, daily USD rows, scope, and cumulative reporting coverage before any separate screening approval. Preserve the original downloaded bytes under the verified operator storage directory as `<archiveRef>.cost-export`, using a distinct UUID and the same restricted permissions as a reconciliation record. For each snapshot retain a protected export provenance record. Its capture evidence must identify the original export instance, the observed request and original download when generation time is unavailable, and the independently verified observer and times. Pair the request and download with the same verified export reference. The runner binds the provenance to the reconciliation digest, rehashes the protected original export bytes, and rejects archive or original-export reuse in the same history. A copy or redownload does not get a new freshness clock. [Protected archive reader](../../apps/api/scripts/discovery-quality-storage.mjs)

Establish the initial reconciliation once under `snapshotBaselineRecordId` after a separate written baseline decision. Use the protected store's exclusive durable write and retain the seal for the life of this policy. It binds the scope, exact original snapshot and provenance binding, and initial reconciliation timestamp. The owner authorizes the active policy status under `snapshotPolicyStatusRecordId`, including the sealed baseline record digest. The amended baseline and status have their own fixed IDs. Preserve seven-day records for audit. Amended approvals, baseline, status, reconciliation and provenance records bind the current policy version and both merge identities. The durable screening execution marker keeps its existing ID across both policies. Use the same reporting start across the history and preserve the December 1, 2026 ledger coverage. Each refresh binds the original snapshot and its immediate predecessor. Reconcile changed or missing prior rows before submission. A refresh does not replace the seal. [Snapshot schema and verifier](../../apps/api/scripts/discovery-nano-snapshot-policy.mjs)

The separate screening approval pins the exact reconciliation and provenance record digests in `snapshotBindings`. The record digest is SHA-256 of `JSON.stringify` on the parsed restricted JSON. The operator and observer verify full snapshot coverage, charge attribution, existing holds, and remaining contingency. The verifier re-reads both owner policy status and the exact screening approval before claiming the durable marker and again immediately before transport. Publish a revoked policy status or withdraw the active status record to stop admission. Withdraw or replace the screening approval to stop that approval. Missing, changed or revoked authorization blocks transport, and any existing marker stays consumed.

The strict cutoff-based approval format remains on its existing path. Snapshot policy approval grants no screening request. Keep the separate single-use approval and preflight requirements, including fresh pricing and a valid snapshot through final transport admission.

## Initial Luna screening proposal

| Profile and provider ID                     | Configuration                                                                                                       | Max requests | Complete local deadline | Maximum token estimate | Planning reserve |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | -----------: | ----------------------: | ---------------------: | ---------------: |
| `openai-6-luna-discovery-v1` / `gpt-6-luna` | Standard short context, `reasoning.effort=none`, strict JSON Schema, `store:false`, zero tools, 2,200 output tokens |            1 |                    20 s |               $0.00210 |           $0.003 |

This package prepares the live mode. A future owner-approved window requires a clean exact source SHA, explicit profile and live mode, verification of model access and rates, and a fresh Handovr-only spend reconciliation. Verify the fixture against the 10,000-token input allowance using a compatible local tokenizer and a margin for framing and schema. Verify the reserve and remaining allowance before recording authorization. Record the approved run count and deadline with the authorization. One execution submits at most one request and has zero retries. The runner rejects paid execution from CI and refuses a profile past its documented shutdown.

The live CLI switches are `--execute-live`, `--profile`, `--confirm-owner-approval`, `--confirm-usage-reconciled`, `--remaining-usd` and `--verified-estimate-usd`. Supply the project key through the operator environment only after authorization and reconciliation. Stop when the one request completes or expires. Treat a timeout as potentially billable and reconcile before another independently authorized attempt. Use LA01's existing result for the legacy comparison.

Use the prepared command only after recording explicit owner approval and setting both amounts from the verified preflight.

```powershell
pnpm --filter @handovr/api discovery:envelope --execute-live --profile openai-6-luna-discovery-v1 --confirm-owner-approval --confirm-usage-reconciled --remaining-usd $verifiedRemainingUsd --verified-estimate-usd $verifiedEstimateUsd
```

Record run ID, exact SHA, provider model and snapshot availability, profile/version, prompt version, scenario, request settings and bytes, output ceiling, mode, adapter and submission counts, HTTP status, response stages, elapsed and stage durations, outcome, known or unknown usage, estimated cost and zero retries. Keep only the redacted diagnostic result. Body transfer completion and completed provider status are recorded separately. Capture prospective account access as pending until verified. The diagnostic discards provider bodies, reasoning and raw proposal text.

Require an exact `gpt-6-luna` returned identity to pass the model compatibility check. Record `responseAccounting` and `proposalSchemaValid` alongside the requested model and profile. An absent receipt remains unknown. An invalid receipt rejects the envelope. A mismatched, missing or unsafe model identity fails candidate compatibility even when token counts are valid. Unresolved pricing remains unknown, including when a request may have incurred expenditure. [Provider identity and accounting policy](../acceptance/M6-B2-R01-provider-identity-and-usage-accounting-integrity.md)

One successful screen can establish basic operability for the exact fixture. For a later sample, record all completions and failures and report sample size and exclusions. Standalone design objectives are a typical complete response within 1.5 s and a nearest-rank P95 within 3 s. The production discovery deadline stays at 6.5 s. Caller-perceived meaningful adaptive reply targets remain median at most 2 s and nearest-rank P95 at most 4 s. A single observation cannot establish either latency distribution.

## Human adjudication

Discovery keeps the existing 24 scripted cases. For the later quality sample, pin the following scenario IDs and one-based turn ordinals to the reviewed fixture revision. Construct any preceding context with the existing scripted evaluator before submitting the selected turn. The maximum is one provider request per sampled eligible turn.

| Fixture and turn               | Evaluation focus                                            |
| ------------------------------ | ----------------------------------------------------------- |
| `complete-process`, 1          | Complete initial supplier onboarding and LA01 comparability |
| `hidden-exception`, 2          | Exception routing and approval                              |
| `missing-approval`, 2          | Unresolved approval evidence                                |
| `contradictory-durations`, 2   | Conflicting quantities and valid source pair                |
| `complete-process`, 3          | Uncertainty about which policy applies                      |
| `expense-approval`, 1          | Transfer and missing-receipt condition                      |
| `eval-r01-006`, 1              | Preservation of 30 days and its unit                        |
| `unsupported-business-rule`, 1 | Unsupported rule and explicit negation                      |
| `explicit-termination`, 1      | Deterministic closure with zero requests                    |
| `consent-and-scope`, 1         | Inadmissible evidence and zero requests                     |

Freeze the gold annotations before the sample and record any adjudication rubric changes with the exact source and fixture revisions. [Fixture sets](../../evaluations/fixtures) · [Historical discovery rubric](../../specs/05-discovery-evaluation.md)

Retain a separate restricted quality record per eligible synthetic turn. Its fields are run ID, source SHA, fixture/scenario ID, exact profile and prompt, validated structured proposal, its synthetic source references, rubric revision, reviewer, per-item gold match and reason, and adjudication time and disposition. For artifacts, the proposal field is the existing validated synthesis proposal and the source list includes only its synthetic claim and turn references. Exclude raw transport output, reasoning and credentials. The reviewer inspects and redacts any evidence before committing a summary. Raw quality records require restricted storage.

Score supported proposed claims over all proposed claims for precision (at least 90%) and recovered gold claims over all gold claims for recall (at least 80%). Verify every cited source is eligible and in scope (100%). Independently judge semantic support. Score correctly recovered gaps and contradiction pairs against gold totals (at least 80% each), question relevance against annotated intent (at least 85%), and deterministic security cases against all required cases (100%). Record counts, disputed matches, failures and denominator choices. Human review adjudicates ambiguity and unsupported inferences.

For a later separately approved artifact request, use the established supplier-onboarding source and rendered batch. Check all six artifact kinds, provenance through scoped claims to final source turns, unresolved gaps, uncertainty, negation, rules, exceptions, conditions, quantities and units. Review each factual assertion or relationship against gold evidence and record pass, failure and rationale. Require at least 90% faithfulness and zero unsupported authoritative claims or fabricated source references. Separately record whether publication completed within 120 s, whether the whole batch committed atomically, and whether failure handling and previous versions were preserved. The scripted positive and adverse suites remain the deterministic controls. [Artifact acceptance evidence](../acceptance/M6-artifact-faithfulness.md)

## Cost reconciliation

The December 9 historical ledger records $0.001 in posted Handovr OpenAI usage, $0.020 reserved for an earlier cancellation, $0.020 for M6-LIVE-001 and $0.008 for LA01. After $0.048 of outstanding reserves, the provisional remaining allowance was $0.201 of $0.25. The cumulative Twilio ceiling is $2. Refresh both ledgers before their next paid operations.

| Future scope                     | Max Luna requests | Input allowance per request        | Output allowance per request    | Max token estimate | Reserve |
| -------------------------------- | ----------------: | ---------------------------------- | ------------------------------- | -----------------: | ------: |
| One representative diagnostic    |                 1 | 10,000                             | 2,200                           |           $0.00210 |  $0.003 |
| Initial screening round          |                 1 | 10,000                             | 2,200                           |           $0.00210 |  $0.003 |
| Later discovery quality sample   |                 8 | 10,000                             | 2,200                           |           $0.01680 |  $0.024 |
| One artifact synthesis           |                 1 | 110,000                            | 8,000                           |           $0.01500 |  $0.025 |
| Later two-call acceptance window |                12 | 10,000 discovery, 110,000 artifact | 2,200 discovery, 8,000 artifact |           $0.05100 |  $0.080 |

Estimates use $0.10 uncached input, $0.01 cached input and $0.50 output per million at Standard short-context rates with zero credited cache hits. Reasoning, if used, consumes the output allowance. The two-call estimate includes at most ten discovery invocations and two syntheses. Input allowances are preflight planning bounds, especially for variable artifact framing and synthesized provider usage. Verify actual tokenization, effective tier, cache write effects, pricing and unresolved receipts before authorization. The diagnostic is the screening round here. Counting it once, the four reserves total $0.132, for $0.069 provisional headroom in the historical ledger. Actual reconciliation may change the fit. [OpenAI pricing](https://developers.openai.com/api/docs/pricing)

## Latency contingency

| Option                                   | Tradeoff to evaluate                                                                                                                                                                                        |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema-preserving proposal compaction    | Can reduce visible token cost. Check preservation of recall, evidence, conditions, units and uncertainty.                                                                                                   |
| Lower supported reasoning                | Luna already selects the lowest documented setting. Any profile with nonzero effort needs measured benefit within the fixed output budget.                                                                  |
| Streaming structured output              | Separates response headers, first nonempty output-text delta and complete validation in the standalone diagnostic.                                                                                          |
| Deterministic acknowledgement            | Can shorten perceived silence. Track separately from meaningful adaptive response and preserve barge-in.                                                                                                    |
| Fast conversation plus deeper extraction | May decouple response time from structured extraction. Requires explicit approval for additional mandatory invocations and bounded background work with scoped consent, interruption and durable authority. |

Use measured compatibility before opening a separate architecture decision. The staging rehearsal must rerun credential-free startup, both packages, Studio anti-framing and protected durable smoke before separately authorized live acceptance. Preserve the voice-only limits and original callback restoration procedure. [Deployment procedure](m6-deployment.md) · [Release freeze](m6-release-freeze.md)

## M6-B2-LA01 outcome

The initial Luna screening ran once. The exact model matched and its strict proposal and receipt were valid. Complete latency was 11.768 seconds and exceeded the 6.5-second production reference. Review the timing and the unresolved pricing attribution before deciding on a focused latency investigation. Any additional inference requires a new expenditure decision and owner authorization. [Screening evidence](../acceptance/M6-B2-LA01-luna-discovery-screening.md)

M6-B3 prepares one streaming observation using the accepted Luna request and the same identity and accounting policy. Use the historical non-streaming trace as context, and apply the independently authorized quality and caller-facing evaluation gates before considering a profile or architecture change. [Prepared streaming procedure](m6-discovery-latency-diagnostics.md#future-luna-streaming-probe)
