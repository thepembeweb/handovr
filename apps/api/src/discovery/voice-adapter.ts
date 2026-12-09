import {
  questionHistoryEntries,
  type DiscoveryExecutor,
  type DiscoveryOutcome,
  type DiscoveryQuestion,
  type QuestionAnswerLink,
  type QuestionContext,
} from "@handovr/discovery/runtime";
import type { RecoveryState } from "./telemetry.js";
import type { DecisionProgress } from "./decisions.js";
import type { Session } from "../voice/store.js";

export type VoiceDiscoveryOutcome =
  | (DiscoveryOutcome & { decisionKey?: string | undefined })
  | {
      kind: "operation_recovery";
      state: RecoveryState;
      progress?: DecisionProgress | undefined;
    };

export type CompletedTurnDiscovery = (
  input: { session: Session; eventId: string },
  control: {
    signal: AbortSignal;
    questions: readonly DiscoveryQuestion[];
    precedingQuestion?: QuestionContext | undefined;
    recentExchanges?: readonly QuestionAnswerLink[];
    onDiagnosticsWritten?: (elapsedMs: number, confirmed: boolean) => void;
    onResolvedTurn?: (turnId: string) => void;
    onModelRequested?: (() => void) | undefined;
    modelWindowAvailable?: () => boolean;
    controlWindowAvailable?: () => boolean;
    requestsRemaining: number;
    consecutiveFailures: number;
  },
) => Promise<VoiceDiscoveryOutcome>;

export function createVoiceDiscoveryHandler(
  execute: (
    ...args: Parameters<DiscoveryExecutor>
  ) => Promise<VoiceDiscoveryOutcome>,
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
    if (!turnId) return { kind: "failure", reason: "persistence_failure" };
    control.onResolvedTurn?.(turnId);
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
        questionHistory: control.questions
          .slice(-12)
          .flatMap(questionHistoryEntries),
        questionAttempts: control.questions,
      },
    );
  };
}
