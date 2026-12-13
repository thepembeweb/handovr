# M6 release freeze

Before freezing a release, recheck the official model lifecycle evidence and run the credential-free model readiness command against the proposed discovery and artifact profile settings. Both workloads must pass for the February 17, 2027 support horizon. Production startup rejects evaluation-only profiles. The dated release check separately rejects legacy profiles and enforces the support horizon. The legacy model has a known retirement conflict. Luna remains evaluation-only pending measured evidence and explicit selection. [Model-profile evaluation](m6-model-profile-evaluation.md)

The competition refresh confirms the submission deadline of 25 January 2027 at 17:00 PST, or 26 January at 03:00 SAST. The internal target is 20 January 2027. Keep free testing through 17 February at 03:00 SAST. Recheck the official rules, eligibility evidence and the authenticated entry form on submission day. [Competition requirements](../release/competition-requirements.md)

```mermaid
flowchart LR
  L[Controlled live acceptance] --> R[Independent review and passing main CI]
  R --> J[Verified judge account and dial-in]
  J --> P[Owner license and publication approval]
  P --> V[Verified public video and release IDs]
  V --> O[Owner sign-off and submission]
  O --> F[Freeze submitted release]
```

- Record exact release SHA, Vercel ID and URL, Neon migrations, phone number, test instructions, evaluation report and owner sign-off after approved release and final live acceptance.
- Inspect the tracked tree and reachable Git history for secrets. Audit dependency notices, synthetic data, ownership and employer IP. Review screenshots and media for personal data, invitation codes and credentials.
- Obtain explicit license choice and repository publication approval. Verify the recognized license and immutable source SHA on the public repository.
- Verify independent judge login and renewal, free testing access through judging, participant publication consent, public YouTube URL and runtime.
- Submit the required English description, public repository, video, dial-in and testing instructions. Record the submission and freeze the repository, deployment and video as required. Use a separate fork for further development during the freeze.

The repository remains private. License, publication, release identity, judge access, video and final sign-off are pending.

Use the [release execution checklist](../release/release-execution-checklist.md) for owner authorizations, ordered operations, verification and rollback. Freeze the exact source SHA, package digests, deployment identifiers, versioned instructions and reviewed video. Follow the organizer's limited exception process for changes to the judged entry after the deadline.

## M6-I-002 preparation evidence

Review the [candidate freeze record](../release/M6-I-002-candidate-freeze-preparation.md) for exact model decisions, Actions recovery, package readbacks and the committed-source export procedure.
