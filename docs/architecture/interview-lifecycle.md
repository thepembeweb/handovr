# Interview lifecycle (M0-R01)

The permitted transitions are defined by `validateTransition`. Created may
connect, request consent, fail or cancel. Connecting may request consent,
fail, cancel or be interrupted; it cannot activate directly. Awaiting consent
may activate only with granted consent, cancel, fail or be interrupted.
Active may complete, be interrupted, fail or cancel. Completed or interrupted
may enter processing; an interrupted interview retains its termination reason
and is not thereby represented as a successful completed call. Processing may
become review-ready or fail. Review-ready, failed and cancelled cannot return
to active. Interrupted may also fail or cancel.

Repeated terminal transitions return `TERMINAL_DUPLICATE`; callers must not
repeat closure actions. Completed, interrupted and cancelled notifications
after processing, and terminal notifications after review-ready, cannot
regress state. `validateTerminalNotification` distinguishes provider callbacks
from processing transitions and ignores any terminal callback after closure.
A processing-to-failed transition can still represent an actual processing
failure. Future callback handling must durably deduplicate provider events
and job creation.

Created/connecting require pending consent. Active requires granted consent,
disclosure and a matching accepted consent record. Completed requires granted
or subsequently withdrawn consent. Failure, cancellation and interruption may
occur before consent. Other post-call states can preserve pending consent when
an interview was interrupted before discovery. Withdrawal cannot leave an
interview active. Consent itself is never inferred from lifecycle status.

## Live discovery eligibility (M0-R03)

`assertInterviewDiscoveryAllowed` parses the canonical interview contract and
permits ordinary live discovery only when the interview is active with
granted consent and a matching accepted consent record and disclosure.
Created, connecting, awaiting consent (including granted but not yet active),
completed, interrupted, processing, review-ready, failed and cancelled
interviews cannot use the ordinary live turn application boundary. Pending,
declined or withdrawn consent cannot authorize discovery. The current turn and
every source turn used for claims, referenced claims or coverage must have
been recorded at or after the recorded consent instant.

The consent record is authoritative only when supplied from trusted
application or repository state. M1 must independently verify invitation
admission, provider-call binding and the actual consent process before
discovery; M0 does not represent or prove verified live admission.

Post-call artifact generation from previously eligible evidence is separate
from live discovery. Completed evidence is not discarded merely because a
call ended. Whether a previously persisted turn may finish analysis after
closure remains an M1 policy question. Any future bounded finalisation must
prove the turn was durable and consented before closure, cannot reopen voice
or bypass withdrawal/privacy rules, and must enforce idempotency, revisions
and evidence preconditions. No finalisation path is implemented in M0.

M1-R01 preserves completed SME frames already received on an eligible socket during ordinary closure. Withdrawal closes the privacy boundary and prevents uncommitted evidence from being drained. Historical lifecycle and the original consent record stay intact. This policy does not authorize post-call discovery, claim extraction or reopening. [M1 evidence and withdrawal design](m1-persistence-slice.md#lifecycle-and-evidence-boundaries-after-m1-r01)

M1-R02 adds local connection phases around setup. A closing connection cannot claim authority. An in-flight commit may require compensation, which verifies the exact activation binding without granting discovery access. Provisional frames keep the original receipt timestamp and cannot bypass consent or activation timing. [M1-R02 establishment and shutdown](m1-persistence-slice.md#session-establishment-and-bounded-shutdown-after-m1-r02)
