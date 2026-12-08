# M0-R03 consent and lifecycle enforcement

## Baseline and finding

- Reviewed and effective remediation baseline: `b23a5bd2fc2beb838b1b11da18749a17343947c3`.
- Planning baseline: `e8e2fe4461f9139fdbabab43f520f8ba391e72c4`.
- No intervening commits were present at fetch.
- M0-R02-012 (P1): a created, pending-consent interview could issue an
  authoritative turn command. Its transactional preflight also failed to
  recheck lifecycle and consent.

The root cause was that parsing an interview and validating its evidence did
not establish that live discovery was currently permitted. A regression test
against the reviewed head reproduced this bypass before the fix.

## Resolution

`packages/discovery/src/lifecycle.ts` now exports the canonical
`assertInterviewDiscoveryAllowed` policy. `turn-application.ts` calls it
before allocating IDs, captures a defensive consent snapshot, and rechecks it
at preflight even if the interview revision is unchanged. Current turns,
new claim sources, coverage assessments and referenced existing claim sources
must be at or after the consent timestamp, compared as parsed instants.

| Interview state                                  | Consent                                        | Ordinary live discovery |
| ------------------------------------------------ | ---------------------------------------------- | ----------------------- |
| Created, connecting                              | Pending                                        | Denied                  |
| Awaiting consent                                 | Pending or granted                             | Denied until active     |
| Active                                           | Granted with valid matching accepted record    | Allowed                 |
| Active                                           | Pending, declined, withdrawn or invalid record | Denied                  |
| Completed, interrupted, processing, review-ready | Previously granted                             | Denied                  |
| Failed, cancelled                                | Any                                            | Denied                  |

`packages/discovery/tests/turn-application.test.ts` now uses an active,
consented synthetic fixture and covers the original created/pending regression,
the lifecycle and consent matrix, temporal boundaries including offsets,
pre-consent claims and assessments, referenced existing claims, changed
consent and lifecycle at preflight, and no ID allocation on ineligibility.
Existing artifact, fixture, evidence, coverage and command protections remain.
The supplier fixture already has matching consent preceding discovery.

## Handoff and limitations

M1 must verify invitation admission, provider binding and real consent; the
M0 contracts do not prove live admission. M3 must recheck current eligibility,
consent snapshots and source timestamps within the atomic transaction; no
database transaction is implemented here. Post-call artifact generation is
separate from live discovery. A possible bounded post-call finalisation of
previously persisted turns remains unresolved and is not implemented; its
privacy, withdrawal, closure, idempotency and revision conditions are
documented in [interview lifecycle](../architecture/interview-lifecycle.md).
Evidence eligibility is not semantic verification.

## Validation and review

The M0-R02 baseline recorded 136 tests. The local run passed 160 tests
(24 additional): 57 contracts, 87 discovery, 12 API, three web and one
fixture. Frozen installation, formatting, lint, typechecking, tests and build
passed. The built API responded with provider credentials unset and the
frontend built. A targeted credential-pattern scan found no matches; it is not
a comprehensive secret audit.

Exact-head CI and re-review readiness are reported on the existing PR after
the final commit is pushed. Independent source re-review is required; no
independent acceptance, live provider or database transaction acceptance is
claimed.
