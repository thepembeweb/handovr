# M6-I-002 candidate freeze preparation

**State:** Candidate freeze pending. The merged starting point is `c542e2fa42910f986fb1d106118c63e399a40454` from [PR #43](https://github.com/thepembeweb/handovr/pull/43). This worktree prepares the narrow release fixes and release artifacts of M6-I-002. The subsequent packages retain separately authorized deployment, judge access, demonstration and publication. [Approved release sequence](M6-I-001-release-execution-roadmap.md)

## Source corrections and profile evidence

Production voice rejects registry profiles marked `evaluation_only` at startup. This closes the configuration path that previously accepted Luna and Nano discovery on Vercel even though neither was qualified. The existing pilot startup and adapter fences remain in place. Local compatibility checks and the deferred operator programs keep their existing scope. The packaged startup smoke checks all four evaluation profiles before any provider transport, and the separate release-readiness command still requires both production profiles to be approved and within the support horizon. [Validation](../../apps/api/src/config.ts) · [Startup smoke](../../apps/api/scripts/smoke-vercel.mjs) · [Release freeze](../runbooks/m6-release-freeze.md)

The source defaults remain `openai-4.1-mini-discovery-v1` and `openai-4.1-mini-artifact-v1` using `gpt-4.1-mini-2025-04-14`. Its published shutdown is 14 January 2027, before the required support through 17 February 2027. The owner chose to supply existing independently accepted evidence. Capture the actual evidence before qualifying and selecting either workload. The model catalog and prior offline fixture counts establish compatibility inputs only. PR #42's count-only evidence, the deferred pilot and the deferred Nano and artifact programs retain their recorded authorization boundaries. [OpenAI lifecycle](https://developers.openai.com/api/docs/deprecations) · [Accepted approval boundaries](../acceptance/M6-C-LA02-owner-authorization-packet.md)

| Workload  | Evidence required to approve the exact configuration                                                                                                                                                                                                                    |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discovery | Selected profile and exact served model identity, dated lifecycle through 17 February 2027, scope/access and pricing basis, strict structured response and grounded follow-up adjudication, and measured valid completion within the existing discovery deadline.       |
| Artifact  | Separate selected profile and exact served model identity, same lifecycle and receipt requirements, a measured bounded synthesis with all six scoped outputs and exact evidence links, and independently accepted human faithfulness within the documented quality bar. |

Before any freeze, pass `pnpm --filter @handovr/api model:readiness --verified-since YYYY-MM-DD` for the selected configuration, using the actual dated lifecycle review. Record the exact accepted engineering tree and model evidence separately from any staged or deployed identity. [Model selection decision](M6-I-001-owner-decision-packet.md) · [Release guard and readiness](../runbooks/m6-model-profile-evaluation.md)

## GitHub Actions recovery in this feature

GitHub reported the same pre-start billing failure for both the M6-I-001 pull request and the merged main workflow. Both `validate` jobs have zero steps. Repository Actions are enabled and the repository runner inventory is empty. The Actions usage endpoint was unavailable under existing authentication. The annotation is consistent with a payment, account lock or budget issue, and it does not distinguish those conditions. Treat GitHub Actions recovery as an open M6-I-002 acceptance item. The workflow continues to require its existing Ubuntu, PostgreSQL, Chromium and package checks. [PR run](https://github.com/thepembeweb/handovr/actions/runs/49117692427) · [Merged-main run](https://github.com/thepembeweb/handovr/actions/runs/49118135175) · [GitHub billing recovery](https://docs.github.com/en/billing/how-tos/troubleshooting/locked-account)

1. Verify that the engineering repository is private before uploading M6-I-002. GitHub repository view and REST metadata reported it as public at intake. Review the visibility and existing exposure under the approved ownership process.
2. Use the owner-confirmed Actions billing remediation or an authorized isolated runner. The existing credentials did not establish billing administration access or a payment or spend-limit resolution. A runner change would require a verified runner and equivalent Linux, disposable PostgreSQL and browser execution.
3. After the owner confirms resolution, retry the failed exact merged-main workflow without modifying it. Open the authorized private draft using the committed branch exclusion and verify successful GitHub CI at the eventual M6-I-002 head. Record the workflow URLs, actual attempts, conclusions, and corresponding SHAs. Run the same checks after the owner-approved merge. Local validation remains separate evidence.

## Clean source and license

The owner selected MIT in this assignment and supplied **Pemberai Sweto, 2026** for the provisional copyright line. The exact-source exporter writes it as `LICENSE` in the local clean candidate. Entrant eligibility, the publication-rights and ownership attestations, final attribution confirmation, and applicable third-party notices remain approval prerequisites. This license is prepared for the curated source package. The owner-approved engineering/public repository separation still applies. [MIT license reference](https://opensource.org/license/mit) · [Rights and dependency checklist](dependency-license-review.md)

The historical exporter invocation still generates its historical preparation snapshot. The explicit release invocation reads the base allowlist, release overlay and templates from the nominated commit. It retains needed runtime imports and the credential-free CI manifest check. It omits private financial, acceptance and paid operator entry points and their dedicated tests, and derives the public API manifest by removing the omitted paid execution script. The private engineering validation suite remains intact. The output has provenance hashes for the payload and both policies. [Source exporter](../../scripts/export-public-candidate.mjs) · [Release overlay](public-candidate/release-scope.json)

```powershell
node scripts/export-public-candidate.mjs OUTPUT YYYY-MM-DD --source EXACT_ENGINEERING_SHA
```

Run a frozen install, deterministic and browser validation, local database migrations, both package builds and signed scripted smokes from a disposable clean-source clone. Initialize only the verification copy as a new Git repository when rehearsing from an export so the Git ignore test has the same context as CI. The offline discovery CLI loads the excluded Nano operator module only when its private command is selected. Independently recheck redacted secret findings, source hashes, file scope, notices, media and license detection on the final release export. The draft notice inventory is suitable for review. Exact obligations for distributed compiled packages or native dependencies remain part of the final distribution review.

## Freeze checkpoint

| Evidence              | Required for source acceptance                                                                                                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engineering source    | Identical reviewed commit, exact successful GitHub CI and independent approval.                                                                                                                    |
| Release configuration | Selected supported discovery and artifact profiles with independently accepted timing, quality and billing evidence. Preserve current consent, validation, scope and durable lifecycle safeguards. |
| Package identities    | Exact Studio and voice-only package manifests and hashes, scoped environment inputs, matching database migrations, function inventory, and a separately approved deployment/rollback package.      |
| Public-source status  | Repeat the committed-SHA export and independent build/scan after source acceptance. Confirm rights, clear notices and record the final export manifest digest.                                     |
| Owner approval        | Record the decision to freeze the exact engineering and export identities. Deployed, public repository and submitted identities are established in their own approved release stages.              |

Provider deployment, model qualification runs, approval deposits, live calls, reserve changes, judge provisioning and submission remain outside the execution authority of this preparation. The prior deferred evaluations and open findings retain their recorded scope. [Post-release backlog](M6-I-001-post-release-backlog.md)
