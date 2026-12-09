# Studio API

Studio authentication is enabled with `STUDIO_ENABLED=true`, `STUDIO_ORIGIN` and the canonical `DATABASE_URL`. HTTP writes require the session cookie, exact browser origin, and `X-CSRF-Token`. Login uses Origin and rotates any prior token. All access uses current project ownership.

| Method      | Path                                                                        | Purpose                                                                |
| ----------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| POST        | `/api/auth/login` and `/api/auth/logout`                                    | Authenticate or revoke the session                                     |
| GET         | `/api/auth/session`                                                         | Current trusted session and CSRF value                                 |
| GET         | `/api/dashboard`                                                            | Scoped counts and recent persisted events                              |
| GET, POST   | `/api/projects`                                                             | List or create projects                                                |
| GET, DELETE | `/api/projects/:id`                                                         | Project, participant and interview lists or expected-revision deletion |
| POST        | `/api/projects/:id/participants`                                            | Add an SME                                                             |
| POST        | `/api/projects/:id/interviews`                                              | Create an interview for a scoped SME                                   |
| GET         | `/api/interviews` and `/api/interviews/:id`                                 | Scoped index and lifecycle detail                                      |
| POST        | `/api/interviews/:id/invitations`                                           | Issue or explicitly replace at the expected interview revision         |
| GET         | `/api/interviews/:id/discovery`                                             | Historical assessment, completion, gaps and contradictions             |
| GET         | `/api/interviews/:id/transcript` and `/api/interviews/:id/transcript/:turn` | Paged transcript or exact eligible turn and associated claims          |
| GET         | `/api/interviews/:id/claims`                                                | Claim review queue                                                     |
| GET         | `/api/claims/:id?revision=N`                                                | Exact evidence and optional historical claim revision                  |
| POST        | `/api/claims/:id/review`                                                    | Audited review, revision control and invalidation                      |
| GET         | `/api/interviews/:id/artifacts` and `/api/interviews/:id/artifacts/history` | Current metadata, batch metadata or history by kind                    |
| GET         | `/api/artifacts/:id`                                                        | Exact canonical version                                                |
| GET         | `/api/interviews/:id/regeneration`                                          | Current and historical authorization requirements                      |
| POST        | `/api/interviews/:id/regenerate`                                            | Authorize the current exact durable requirement                        |
| GET         | `/api/interviews/:id/trace` and `/api/interviews/:id/execution/:job`        | Allowlisted discovery observations and generation trace                |

Projects, participants and interview creation use a client request UUID within server-derived scope to deduplicate retried submissions. Invitation rotation and review send an expected revision. Regeneration sends the exact revision tuple and previous job identity and is transactionally idempotent. Project lists use ID cursors. Transcript uses a sequence cursor. Artifact history uses a version cursor. Trace and discovery provide bounded offset pages.

Errors include a correlation ID and redacted message. Unauthenticated requests receive 401. CSRF failures receive 403. Unknown and unauthorized scoped IDs receive the same 404. The API distinguishes invalid input, current-state conflicts, consent limitations, stale revisions, unavailable generation and unconfirmed persistence. The browser refreshes state before making a fresh decision after conflict or uncertainty.
