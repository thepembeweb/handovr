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
