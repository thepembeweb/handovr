import {
  questionHistoryEntries,
  type DiscoveryExecutor,
  type DiscoveryOutcome,
  type DiscoveryQuestion,
} from "@handovr/discovery/runtime";
import type { Session } from "../voice/store.js";

export type CompletedTurnDiscovery = (
  input: { session: Session; eventId: string },
  control: {
    signal: AbortSignal;
    questions: readonly DiscoveryQuestion[];
    requestsRemaining: number;
    consecutiveFailures: number;
  },
) => Promise<DiscoveryOutcome>;

export function createVoiceDiscoveryHandler(
  execute: DiscoveryExecutor,
  findCommittedTurnId: (
    session: Session,
    eventId: string,
    signal: AbortSignal,
  ) => Promise<string | undefined>,
): CompletedTurnDiscovery {
  return async ({ session, eventId }, control) => {
    if (control.signal.aborted) return { kind: "cancelled" };
    const turnId = await findCommittedTurnId(session, eventId, control.signal);
    if (control.signal.aborted) return { kind: "cancelled" };
    if (!turnId) return { kind: "failure", reason: "authority_lost" };
    return execute(
      {
        projectId: session.projectId,
        interviewId: session.interviewId,
        sessionId: session.sessionSid,
        turnId,
        idempotencyKey: eventId,
        expectedInterviewRevision: session.revision,
      },
      {
        ...control,
        questionHistory: control.questions.flatMap(questionHistoryEntries),
      },
    );
  };
}
