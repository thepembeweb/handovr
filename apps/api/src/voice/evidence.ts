import type { voiceEventSchema } from "@handovr/contracts";
import type { z } from "zod";
import type { Session } from "./store.js";

export const evidenceQueueLimit = 8;
export const evidenceDrainMs = 5000;

type FinalPrompt = Extract<
  z.infer<typeof voiceEventSchema>,
  { type: "final_transcript" }
>;
export type AcceptedEvidence = Readonly<{
  callSid: string;
  projectId: string;
  interviewId: string;
  sessionSid: string;
  revision: number;
  receivedAt: number;
  sequence: number;
  eventId: string;
  text: string;
}>;

const issued = new WeakSet<AcceptedEvidence>();

// The Relay handler supplies its original trusted frame receipt time. Promotion
// after activation retains that timestamp and does not confer durable authority.
export function acceptEvidence(
  session: Session,
  prompt: FinalPrompt,
): AcceptedEvidence | undefined {
  const receivedAt = Date.parse(prompt.timestamp);
  if (
    !Number.isFinite(receivedAt) ||
    receivedAt < session.startedAt ||
    receivedAt >= session.liveUntil ||
    prompt.sessionId !== "relay:" + session.sessionSid ||
    prompt.interviewId !== session.interviewId ||
    prompt.eventId !== "voice:" + session.sessionSid + "_" + prompt.sequence ||
    !Number.isSafeInteger(prompt.sequence) ||
    prompt.sequence <= 0
  )
    return;
  const receipt = Object.freeze({
    callSid: session.callSid,
    projectId: session.projectId,
    interviewId: session.interviewId,
    sessionSid: session.sessionSid,
    revision: session.revision,
    receivedAt,
    sequence: prompt.sequence,
    eventId: prompt.eventId,
    text: prompt.text,
  });
  issued.add(receipt);
  return receipt;
}

export function matchesEvidence(receipt: AcceptedEvidence, session: Session) {
  return (
    issued.has(receipt) &&
    receipt.callSid === session.callSid &&
    receipt.projectId === session.projectId &&
    receipt.interviewId === session.interviewId &&
    receipt.sessionSid === session.sessionSid &&
    receipt.revision === session.revision
  );
}
