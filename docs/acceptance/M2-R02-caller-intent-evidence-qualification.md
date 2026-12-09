# M2-R02 caller intent and evidence qualification

The reviewed and effective remediation baseline is `5c608e1e505328f77b90d061f964f59ae6f02ed6`. The fetched branch matched it. The accepted main baseline is `0c40b8891c7b43f0c149b292255db709c9bb30aa`. The candidate is on `m2-adaptive-discovery-engine` in `C:\projects\handovr-m2`. [Draft PR #5](https://github.com/thepembeweb/handovr/pull/5)

Three focused graph tests failed on the reviewed code before implementation. An unfamiliar ending expression continued discovery, a pending “Yes” committed a universal approval rule and advanced coverage, and a recognised possible stop closed for duration when only the model window was exhausted.

| Finding         | Resolution                                                                                                        | Source files                                                                                                                                                                                                                                                                                                 | Regression tests                                                                                                                                    | Status                |
| --------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| M2-R01-007 (P1) | An unfamiliar, current caller direction can initiate one clarification. Companion discovery changes are withheld. | [Caller intent](../../packages/discovery/src/caller-intent.ts), [graph](../../packages/discovery/src/discovery-graph.ts)                                                                                                                                                                                     | Unfamiliar expression, current-turn binding, invented and stale excerpts, quoted and reported speech, negation, workflow terms, and bounded replies | Resolved in candidate |
| M2-R01-008 (P2) | Qualify contextual evidence before application and preserve self-contained SME statements.                        | [Qualification](../../packages/discovery/src/answer-qualification.ts), [context](../../packages/discovery/src/analysis-context.ts), [question policy](../../packages/discovery/src/question-policy.ts), [types](../../packages/discovery/src/runtime-types.ts), [socket](../../apps/api/src/voice/socket.ts) | Delivery matrix, stale question, critical gap and coverage protection, approval rule, verbatim dependency label, and assistant source rejection     | Resolved in candidate |
| M2-R01-009 (P2) | Process recognised possible stops independently of the model time window and budget.                              | [Graph](../../packages/discovery/src/discovery-graph.ts), [voice adapter](../../apps/api/src/discovery/voice-adapter.ts), [socket](../../apps/api/src/voice/socket.ts)                                                                                                                                       | Zero-budget and sub-window clarification, control deadline, withdrawal with stale output, and invocation counts                                     | Resolved in candidate |

Independent R01 re-review left M2-001 and M2-002 partially resolved. This candidate addresses those residual findings while retaining the accepted M0 and M1 evidence, consent, lifecycle and shutdown protections. [Graph tests](../../packages/discovery/tests/discovery-graph.test.ts) · [PostgreSQL and WebSocket tests](../../apps/api/tests/voice-postgres.integration.test.ts) · [Strict model transport tests](../../apps/api/tests/discovery-model.test.ts)

## Caller-intent decisions

| Input after admission and authority checks                                                            | Application decision                                                            |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Clear direct stop                                                                                     | Close at the caller's request without analysis and preserve admitted evidence.  |
| Recognised possible stop                                                                              | Ask “Would you like to end the interview here?” without invoking the model.     |
| Unfamiliar wording with valid model intent                                                            | Recheck authority. Ask the same fixed question and withhold discovery changes.  |
| Quoted, reported, negated, unrelated or invalidly bound proposal                                      | Continue validated analysis when otherwise eligible.                            |
| Affirmative answer to the actual adjacent, submitted or confirmed, uninterrupted termination question | Close at the caller's request.                                                  |
| Explicit negative answer to that question                                                             | Invite the caller to continue. The control reply supplies no business evidence. |
| Unclear or unqualified reply to the one termination question                                          | Close with the qualified caller-intent reason.                                  |
| Insufficient time for fenced control speech                                                           | Close through the duration path and preserve evidence.                          |

The strict proposal requires the exact current SME turn and a present, complete caller clause. The application checks the clause for direction about the current interview, including exclusions for quoted and reported instructions, negation and unrelated operational text. Valid model intent only selects clarification. A reliably associated reply to that control question can determine caller direction without qualifying as consequential business evidence. A caller stop preserves granted consent.

```mermaid
flowchart TD
  A["Admit final SME evidence"] --> B{"Consent and session authority"}
  B -->|Lost| W["M1 privacy or authority termination"]
  B -->|Current| C{"Deterministic caller control"}
  C -->|Stop| D["Acknowledge and close"]
  C -->|Possible or declining| E["Check safe control time"]
  C -->|Unresolved| H["Qualified closure"]
  C -->|Ordinary turn| F["Check model window and budget"]
  F --> G["One structured analysis"]
  G -->|Supported caller intent| E
  G -->|Discovery proposal| I["Qualify evidence before application"]
  E -->|Time available| J["Clarify or resume"]
  E -->|Time insufficient| K["Duration closure"]
```

The control path uses a 400 ms minimum before attempting the fixed response. The database and transport fences still enforce the hard deadline and preserve the terminal reserve. Known caller control consumes no model request. Ordinary admitted adaptive attempts may conservatively count against the session budget. The graph separately records analysis-port entry. The default M1 behaviour and evidence-only finalisation retain their existing paths.

## Contextual evidence qualification

| Delivery and answer                                                                    | Qualification                                                                                                           |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Any delivery or missing question, with a self-contained business statement             | Apply normal proposal and evidence checks.                                                                              |
| Confirmed uninterrupted adjacent question and a relevant short answer                  | Use the question as context and cite the SME turn. An affirmative answer to an open question still needs clarification. |
| Pending uninterrupted adjacent question with a consequential fragment                  | Withhold knowledge changes and ask for a self-contained answer.                                                         |
| Pending dependency question with a verbatim tool label                                 | Permit a draft entity label without a relationship, rule, gap resolution or coverage change.                            |
| Generated, partial, interrupted, unknown, missing or stale association with a fragment | Withhold knowledge changes and clarify.                                                                                 |

The qualification guard covers claims, confirmations, gaps, contradictions and coverage before the opaque application command. The socket consumes the question metadata with the next final prompt and preserves the assistant event reference, target, intent, delivery and interruption. A known question origin becomes stale when another final SME turn intervenes. A later answer never upgrades submission to playback confirmation. Qualification and eligible references still require semantic support and human review.

## Observed scripted examples

| Example                                                                                                     | Scripted result                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A. “Please don't ask me any more questions.”                                                                | Caller-stop closure. Zero model invocations, no further question, admitted evidence retained.                                                                |
| B. “I think we should bring this interview to a conclusion.”                                                | One model invocation. The application asks its fixed clarification and withholds the companion claim and coverage update.                                    |
| C. “The procurement manager ends the emergency approval process.”                                           | One model invocation. The scripted stop proposal is ignored and discovery continues.                                                                         |
| D. Pending Finance approval question and “Yes.”                                                             | The universal rule and coverage update are withheld. The caller is asked to state the detail in their own words.                                             |
| E. Pending Finance approval question and “Finance must approve every emergency supplier before activation.” | The draft rule cites the current SME turn. Delivery stays pending.                                                                                           |
| F. “Should we finish here?” below the full model window                                                     | With safe control time it asks the fixed question at zero requests. Without safe control time it closes for duration. Both paths use zero model invocations. |

The prompt is `business-process-analysis-v3`. The model, strict Zod proposal and nullable intent wire representation remain in use. Two questions in R01-002 now explicitly annotate simulated confirmed delivery to retain the original positive contextual assertions. The interrupted case retains its historical clarification expectation. R02 separately exercises pending delivery. [R02 annotations](../../evaluations/fixtures/m2-r02.json) · [Evaluation methodology](../runbooks/m2-discovery-evaluations.md)

## Validation and evaluation results

Local Node 22.19.0 and pnpm 10.28.1 passed frozen installation, formatting, lint, type checking, tests and build. The complete suite passed 390 tests, up from 357, with 33 additions, 68 disposable PostgreSQL 17 integrations and zero skips. Local Vercel packaging, packaged HTTP and signed WebSocket smoke, credential-free API startup and public package export resolution passed. [PR and exact-head CI record](https://github.com/thepembeweb/handovr/pull/5)

| Scripted group     | Passed | Claim precision, recall and provenance | Question intent |
| ------------------ | -----: | -------------------------------------: | --------------: |
| Historical primary |    8/8 |                             14/14 each |           11/11 |
| Historical M2-R01  |    7/7 |                               6/6 each |           21/21 |
| M2-R02             |    7/7 |                               1/1 each |             5/5 |
| Transfer           |    2/2 |                               9/9 each |             2/2 |

R02 passed 5/5 caller-intent checks, 3/3 contextual qualification checks, 7/7 model invocation assertions, 1/1 question-target check and 1/1 completeness check. Historical deterministic security passed 5/5. The supplier simulation retained eight claims and 95% coverage, with incomplete discovery at caller-stop closure. Evaluation run `1ae776bc-49a7-4d1e-8600-3dd22bed2a23` used prompt `business-process-analysis-v3` and scripted model `discovery-script-v3`. Provider spend was zero.

## Handoff and live gates

M3 must durably bind canonical assistant and SME identities to the scoped session and current generation. It must retain delivery and interruption evidence, contextual uncertainty, caller-intent clarification state, question attempts, typed termination, completeness and separate model invocation telemetry. M4 consumes eligible evidence, unresolved items, completeness and the reason the interview ended.

M1-LA-001 concurrent Relay corroboration, M1-LA-002 caller-perceived latency and M1-LA-004 live silence closure remain pending. M1-LA-003 retains the narrow billing exception and M1-LA-005 retains the approved routing disposition. Real-model quality, semantic adjudication and integrated live adaptive acceptance require separate authorization. Independent source re-review is pending. [Sequencing amendment](../../specs/04-implementation-roadmap.md#owner-approved-sequencing-amendment--2026-12-08-sast)
