# M6-K-001 offline release preparation

**Phase A complete. Publication and submission gated.** This private record tracks preparation and approval dependencies. The final release manifest requires observed public source, video and submission identities.

## Baseline and review

On 14 December 2026 SAST, GitHub reported [PR #50](https://github.com/thepembeweb/handovr/pull/50) merged at 08:15:26 SAST. The accepted head is `39dc838c87d432913f317dfbe4f715a26beef985`. The merge `045671209d3ff33e62c072790283f6a3db4b5240` was the freshly fetched `origin/main`. Its parents were the prior main `b543e861447c72809894cb990bc42780db92f7e1` and the accepted head. Both M6-J-002 commits and the M6-J-001 merge `3cdad22d4beeaaae4e372b5fb29ae2ca7d385b41` passed the ancestry check. The dedicated worktree and branch were clean at that starting commit. The original checkout's status and HEAD matched before and after setup.

GitHub still reports [PR #50 validate](https://github.com/thepembeweb/handovr/actions/runs/49175915214/job/151277305271) failed. Its historical job exposed zero validation steps. The [post-release deferral record](../../../release/M6-J-001-post-release-deferral-record.md) remains in effect.

## Source and privacy

- The authenticated GitHub lookup reported `thepembeweb/handovr` private with `main` as its default branch. It returned HTTP 404 for `thepembeweb/handovr-public`. This establishes that the target is not accessible to the current GitHub identity. Target existence, ownership access and intended public visibility still require confirmation.
- The tracked baseline has 379 paths. A redacted pattern scan covered 1,034 distinct Git blobs reachable from locally available refs, including 14 binaries identified for separate review. The tracked and historical environment/key/log path match was the example environment template. The scan found zero patterns for OpenAI, GitHub, AWS, Vercel/npm/Slack/Stripe tokens, private key headers, or Twilio SIDs. Credential-shaped assignments and database URLs were flagged for contextual review. A pattern scan cannot establish that a secret is absent.
- The private tree and its history contain operator details, private service or repository references, local profile paths, contact-like data, historical evidence screenshots, and Git author emails. Preserve the private history. Use the existing allowlisted export into a separate clean repository. Review final staged files and public author metadata before any push. The export excludes internal decisions, logs and evidence screenshots.
- The first exact-source export stopped at an unclassified release-qualification script. Five qualification operator scripts and their dedicated test need the same exclusion as the private approval and execution code they import. The application runtime and migrations remain in the allowlist.
- The owner selected MIT with a provisional 2026 copyright line. The [license template](../../../release/public-candidate/license.md) exports as `LICENSE`. The [dependency and redistribution review](../../../release/dependency-license-review.md) remains the notice inventory. Contributor and distribution rights, final notices, and GitHub About-page license detection remain approval checks.

## Capture plan

Use the [accepted edit decision list](../../../release/M6-J-002-demo-script-and-storyboard.md), [fictional supplier-onboarding scenario](../../../release/M6-J-002-synthetic-interview-scenario.md) and [independent video review](../../../release/M6-J-002-video-acceptance-checklist.md). Carry forward the [capture authorization checkpoint](../../../release/M6-J-002-capture-authorization-checkpoint.md).

| Scene | Evidence to capture on the authorized run                                                                                                                                                          |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S01   | A genuine caller and agent excerpt from the same supported interview. Label the excerpt if it comes from later in the call.                                                                        |
| S02   | The signed-in Studio project and synthetic participant, before issuing the interview invitation.                                                                                                   |
| S03   | Invitation issue and matching admission and consent. Mask the invitation, DTMF, numbers, account information and private origin.                                                                   |
| S04   | A meaningful adaptive follow-up and the caller's genuine answer. Adjust the narration to the captured answer.                                                                                      |
| S05   | Durable closure, generation and six ready drafts from the same interview. Measure closure to publication and disclose the time cut.                                                                |
| S06   | Open a rule, follow its evidence to the original turn, show a recorded gap and navigate the workflow or graph. Capture a review action and reload to verify persistence if it is shown or claimed. |
| S07   | Close on a clean Studio shot and the approved branding.                                                                                                                                            |

Proposed video title **Handovr — From a phone interview to an evidence-linked handover**. Proposed description **A knowledge manager invites a subject matter expert to a Handovr interview. See the call, the resulting drafts, and how Studio links a rule back to the original conversation.** Use a redacted frame from the approved S06 footage for the thumbnail and a clean Studio frame for the project gallery. The 170-second target includes titles and credits. The final export must be shorter than 180 seconds with English narration or subtitles. Record the original file SHA-256, exact duration, public YouTube URL, video ID, visibility, and signed-out playback evidence. All capture and upload evidence is pending.

## Devpost preview and checks

Use the [accepted private copy](../../../release/submission-draft.md) for title, tagline, problem, workflow, architecture, technical stack and challenges. Preserve its distinction between the scripted local journey and genuine live evidence. Before owner review, add only verified capture outcomes, named team attribution approved for display, and confirmed in-period work. Add the source and video links after publication verification, and approved free judge-access instructions through the official testing field after checking the field's visibility.

The official rules confirm Track 1, the deadline of 26 January 2027 at 03:00 SAST, functional publicly available source with a detectable open-source license, a public YouTube video shorter than three minutes, and free functioning judge access through the judging period. Review the signed-in competition-specific fields, representative authority, registration, project rights, image clearance, final preview and confirmation evidence before submission. [Official rules](https://twilio.devpost.com/rules) · [Competition FAQ](https://twilio.devpost.com/details/faqs) · [Devpost submission flow](https://help.devpost.com/article/122-how-to-enter-a-submission)

## Publication manifest for review

| Item                    | Current candidate or dependency                                                                                                                                |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public source           | Proposed `thepembeweb/handovr-public`, visibility Public, default branch `main`. GitHub lookup returned HTTP 404. Confirm the target with an authorized owner. |
| Source release          | Accepted engineering baseline recorded above. The exported tree and future public Git commit each need their own identifiers.                                  |
| Git reference           | Proposed `m6-k-001` tag at the approved public commit.                                                                                                         |
| Demo video and checksum | Public YouTube required. Exact channel, capture file, duration, checksum and publisher pending.                                                                |
| Devpost                 | [Twilio Voice AI Hackathon](https://twilio.devpost.com/). Exact project URL and signed-in preview pending.                                                     |
| Submission              | Private copy available for review. Final preview awaits verified source, genuine footage, cleared images, attribution and judge testing.                       |
| Operators and window    | Publish, capture, submission and independent verification operators and SAST/UTC windows pending.                                                              |

Conditional A–D decisions remain on operational hold. Capture also requires the approved deployment, signed routing, accepted model profiles, consent, named operators and the applicable cost limits. After confirming those prerequisites and the manifest, obtain separate approval for repository creation or visibility, source push, video upload and publication, Devpost visibility, and final submission. After those operations, collect signed-out verification and Devpost's completed-submission evidence before freezing the release.
