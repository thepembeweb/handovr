# M2-R01 adaptive questioning and interview completion reliability

The local and remote branch initially matched the independently reviewed M2 head `73d95bbc22f55a69bd42db27a2c4591622da490c`. That is the effective remediation baseline. The accepted sequencing baseline is `0c40b8891c7b43f0c149b292255db709c9bb30aa`. The assigned worktree is `C:\projects\handovr-m2`, on `m2-adaptive-discovery-engine`. [Draft PR #5 and exact-head validation](https://github.com/thepembeweb/handovr/pull/5)

Independent re-review left M2-001 and M2-002 partially resolved. The [M2-R02 candidate report](M2-R02-caller-intent-evidence-qualification.md) tracks the three residual findings. The table below preserves the historical R01 candidate claims.

## Source-review traceability

| Finding     | Resolution                                                                                                      | Source                                                                                                                                                                | Regression evidence                                                                                                                              | Status                |
| ----------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------- |
| M2-001 (P1) | Deterministic stop after evidence admission; narrow current-turn model interpretation and bounded clarification | [Intent policy](../../packages/discovery/src/caller-intent.ts), [Graph](../../packages/discovery/src/discovery-graph.ts), [Voice](../../apps/api/src/voice/socket.ts) | Natural-language, quoted, negated and workflow stop cases; local Relay tests at zero remaining requests and below the model time window; R01-001 | Resolved in candidate |
| M2-002 (P2) | Bounded question and answer association with explicit roles, delivery and interruption                          | [Context](../../packages/discovery/src/analysis-context.ts), [Voice adapter](../../apps/api/src/discovery/voice-adapter.ts)                                           | Short answers, context pressure, generated and interrupted prompts, assistant evidence rejection, local Relay association; R01-002               | Resolved in candidate |
| M2-003 (P2) | Per-objective attempts, independent ambiguities, caller-unknown handling and distinct follow-up wording         | [Question policy](../../packages/discovery/src/question-policy.ts), [Voice](../../apps/api/src/voice/socket.ts)                                                       | Follow-up caps after recent history eviction, unknown ownership, gap and contradiction follow-up; R01-003, R01-004 and R01-007                   | Resolved in candidate |
| M2-004 (P2) | Deterministic target authority, full safe competing accounts and qualified rules, constrained gap wording       | [Question policy](../../packages/discovery/src/question-policy.ts)                                                                                                    | Approval authority and duration conflicts, conditional numeric thresholds, invalid spoken wording; R01-005                                       | Resolved in candidate |
| M2-005 (P2) | Explicit current failure, recovery, stale suppression and commit uncertainty handling                           | [Graph](../../packages/discovery/src/discovery-graph.ts), [Voice](../../apps/api/src/voice/socket.ts)                                                                 | Injected transport and commit failures, replay and cancellation, local Relay failure closure; R01-006                                            | Resolved in candidate |
| M2-006 (P2) | Separate completeness assessment, unresolved objectives and qualified exhaustion                                | [Question policy](../../packages/discovery/src/question-policy.ts), [Simulated repository](../../packages/discovery/src/simulated-repository.ts)                      | Coverage with open gaps or contradictions, undefined coverage, budget closure and retained completion metadata; R01-007                          | Resolved in candidate |

The main regression suites are [discovery graph](../../packages/discovery/tests/discovery-graph.test.ts), [mocked OpenAI transport](../../apps/api/tests/discovery-model.test.ts), [local PostgreSQL and WebSocket integration](../../apps/api/tests/voice-postgres.integration.test.ts), and [scripted evaluation](../../packages/discovery/tests/discovery-evaluation.test.ts). Independent acceptance is pending.

## Turn context and authority

```mermaid
flowchart LR
  Q["Previous assistant question"] --> D["Delivery and interruption metadata"]
  A["Durable final SME turn"] --> X["Associate by admitted turn"]
  D --> X
  X --> M["Bounded analysis context"]
  M --> V["Validate proposal and eligible SME evidence"]
  V --> P["Apply with existing opaque turn command"]
```

The current answer and its preceding question are reserved before optional context. The builder includes up to four recent eligible SME answers and their available question context. A mandatory exchange that cannot fit triggers typed context recovery. Pending delivery records submission. The runtime records interruption and keeps generated, partial and unknown delivery qualified. The model receives assistant questions as context and can cite eligible SME turns. A fragment without a safely associated question triggers clarification and contributes no proposed knowledge changes. The opt-in voice adapter records the canonical turn association after its committed-evidence lookup.

The prompt is `business-process-analysis-v2`. The existing strict proposal adds optional `callerIntent` with a current turn ID and exact excerpt. The OpenAI wire schema accepts null when the field is absent. The adapter restores omission before Zod validation. A stop interpretation requires application-recognized first-person departure language or a supported request to end the interaction. A model recommendation to close is assessed using deterministic discovery policy.

## Question selection and attempts

```mermaid
flowchart TD
  A["Read committed discovery state"] --> T["Rank unresolved objectives"]
  T --> H{"Attempt available and useful?"}
  H -->|Yes| W["Choose grounded single-question wording"]
  H -->|No| N["Consider the next objective"]
  N --> T
  W --> S["Record submission and associate the next answer"]
  T -->|No eligible objective| C["Assess completeness and close"]
```

A clarification is keyed to its source answer and retains that identity while the exchange stays ambiguous. Ordinary objectives allow two submitted questions. Critical gaps, uncertain consequential rules and open contradictions allow up to three. Each retry uses distinct wording. If a caller says they do not know, the target stays unresolved and the session moves on. The connection-local attempt list survives eviction from the recent model context and is bounded by the interview request and input limits. Simulation follows the same policy.

The application chooses the target before choosing wording. Contradiction prompts quote competing bounded accounts with their units and conditions. Rule confirmation quotes a safe, bounded rule statement. Constrained gap suggestions must be single open questions grounded lexically in the gap or its related claims. The policy otherwise uses the gap's description, related claim or dimension. Free-form model speech is advisory. Lexical and speech checks are deterministic regressions and semantic relevance still requires adjudication.

## Ending and recovery

```mermaid
flowchart TD
  A["Admitted answer or runtime outcome"] --> V{"Consent and session authority?"}
  V -->|Lost| S["Stop speech and apply the privacy or authority path"]
  V -->|Current| C{"Explicit caller stop?"}
  C -->|Yes| E["Bounded acknowledgement and close"]
  C -->|No| D{"Time and request budget?"}
  D -->|Exhausted| B["Time or budget closure"]
  D -->|Available| F{"Current operation failed?"}
  F -->|Recoverable| R["Fenced, bounded recovery question"]
  F -->|Conflict or uncertain commit| U["Safe closure"]
  F -->|Succeeded| Q["Next question or assessed closure"]
```

Authority and consent are checked first. Explicit caller stop then precedes deadline and resource decisions, followed by failure policy, sufficient discovery and continuation. The socket uses the admitted final transcript to recognize clear stops even when the model is unavailable. It can give the discovery adapter up to 250 ms for a zero-model-budget lookup while time allows. Speech remains subject to the active deadline and the M1 output fence. A transport receipt leaves closing speech pending. Withdrawal continues through M1's privacy path.

A recoverable analysis failure can use one deterministic recovery question under the default two-failure budget. Revision, scope and configuration failures, persistence rejection, and unconfirmed commit close safely when the caller is still authorized. A confirmed commit survives cancellation. A replay carries the commit without another response. The voice admission budget conservatively charges admitted adaptive operations. The graph records model requests when it invokes the analysis port. Logs retain scope, turn correlation, reason, intent, attempt, coverage and unresolved counts without transcript text or credentials.

A telephone interview may end with incomplete discovery. Sufficient discovery requires defined coverage of at least 80%, zero unresolved critical gaps and zero open contradictions. `questions_exhausted` carries the actual score and unresolved and exhausted objective references. The closing wording acknowledges the remaining details.

## Scripted examples

| Example                 | Simulated exchange and observed result                                                                                                                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Contextual confirmation | “Does Finance approve emergency suppliers?” → “Yes, always.” The scripted claim cites the SME answer. The assistant question provides context. The same answer to the Procurement question produces a different claim. An interrupted prompt produces a clarification without a new claim. |
| Contradictory duration  | “Emergency approval expires after 30 days.” → “Emergency approval expires after 60 days.” Both claims remain and the question asks which applies, with both durations in the wording.                                                                                                      |
| Unknown ownership       | “Who checks whether the approval has expired?” → a partial answer → “I’m not sure.” The ownership gap stays open and the next question moves to another objective.                                                                                                                         |
| Explicit stop           | “That’s enough for today. I’d like to end the interview.” Closure acknowledges the request. The admitted transcript remains and the engine makes zero additional model calls.                                                                                                              |
| Qualified completion    | At 85%, a critical ownership gap and an open contradiction remain after eligible attempts are exhausted. The result records `incomplete`, retains the score and both unresolved references, and says that some details still need clarification.                                           |

The historical eight primary and two transfer annotations are retained. Seven additive remediation scenarios score target, attempt, grounded wording, completion and invocation assertions independently of the model script. The evaluation separates exact matching, referential provenance, annotated question intent and local scripted latency from human semantic support, real model behavior and caller-perceived timing. [Evaluation runbook](../runbooks/m2-discovery-evaluations.md)

## Validation evidence

Node 22.19.0 and pnpm 10.28.1 passed frozen installation, formatting, lint, type checking and workspace builds. All 357 tests passed with 59 additions over the reviewed candidate's 298, including 65 tests using real PostgreSQL 17 and zero skips. Local packaged HTTP and signed WebSocket smoke, credential-free API startup and public package export resolution passed. The reviewed baseline's explicit-stop policy was also run in isolation and missed eight natural-language stops while recognizing the direct-command control.

| Scripted group | Cases | Claim precision, recall and referential provenance | Gap and contradiction precision and recall | Question intent | Local median / p95          |
| -------------- | ----: | -------------------------------------------------: | ------------------------------------------ | --------------: | --------------------------- |
| Primary        |   8/8 |                                         14/14 each | 4/4 gaps, 2/2 contradictions               |           11/11 | 6.8 / 54.5 ms over 14 turns |
| Remediation    |   7/7 |                                           6/6 each | 2/2 gaps, 2/2 contradictions               |           21/21 | 4.8 / 7.4 ms over 24 turns  |
| Transfer       |   2/2 |                                           9/9 each | No annotated items                         |             2/2 | 1.5 / 7.0 ms over 4 turns   |

Remediation question targets passed 19/19 and completeness passed 2/2. The historical deterministic security checks passed 5/5. Run `fbc6e41b-4de5-4d41-aa55-f7db544fb02b` used gold `m2-discovery-fixtures-v1` and `m2-r01-v1`, prompt `business-process-analysis-v2` and scripted model `discovery-script-v2`. Provider spend was zero. The supplier simulation retained eight claims, 95% coverage, a critical ownership gap and an open contradiction at caller-stop closure. [Exact-head CI status and link](https://github.com/thepembeweb/handovr/pull/5)

## Persistence and artifact handoff

M3 needs transactional scope and evidence checks, stable canonical question and answer links, intent and target, submission and interruption evidence, per-objective attempt history, commit reconciliation by operation identity, and completeness metadata with the typed termination reason. These are connection-local or simulated in M2-R01. Scope and review status stay on the accepted application boundary. M4 needs the termination reason and completeness assessment alongside eligible evidence, draft claims, conflicting accounts, unresolved gaps and unknown rules. Artifact wording must preserve disagreement, source limitations, and partial discovery.

The sequencing amendment keeps M1-LA-001 concurrent Relay sessions, M1-LA-002 caller-perceived latency and M1-LA-004 live silence closure pending. M1-LA-003 retains its narrow billing exception and M1-LA-005 retains its approved routing disposition. M2 real-model evaluation and integrated live adaptive acceptance require separate authorization. [Sequencing amendment](../../specs/04-implementation-roadmap.md#owner-approved-sequencing-amendment--2026-12-08-sast)
