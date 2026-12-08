import twilio from "twilio";
import { z } from "zod";
import { voiceCommandSchema, voiceEventSchema } from "@handovr/contracts";
import {
  accountSid,
  callbackId,
  callSid,
  sessionSid,
  streamPath,
} from "./settings.js";

export const relayEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("setup"),
    accountSid,
    callSid,
    sessionId: sessionSid,
    direction: z.literal("inbound"),
    customParameters: z.object({ binding: callbackId }),
  }),
  z.object({
    type: z.literal("prompt"),
    voicePrompt: z.string().max(6000),
    lang: z.string().min(2).max(35),
    last: z.boolean(),
  }),
  z.object({
    type: z.literal("interrupt"),
    utteranceUntilInterrupt: z.string().max(6000),
    durationUntilInterruptMs: z.number().nonnegative(),
  }),
  z.object({ type: z.literal("dtmf"), digit: z.string().regex(/^[0-9*#]$/) }),
  z.object({ type: z.literal("error"), description: z.string().max(2000) }),
  z.object({
    type: z.literal("info"),
    name: z.string().min(1).max(64),
    value: z.unknown(),
  }),
]);

export type RelayEvent = z.infer<typeof relayEventSchema>;
type Scope = { sessionSid: string; interviewId: string };

export function normalizeRelayEvent(
  scope: Scope,
  sequence: number,
  timestamp: string,
  event: RelayEvent | { type: "disconnected" },
) {
  const envelope = {
    sessionId: "relay:" + scope.sessionSid,
    interviewId: scope.interviewId,
    eventId: "voice:" + scope.sessionSid + "_" + sequence,
    sequence,
    timestamp,
  };
  switch (event.type) {
    case "setup":
      return voiceEventSchema.parse({ ...envelope, type: "session_connected" });
    case "interrupt":
      return voiceEventSchema.parse({ ...envelope, type: "interruption" });
    case "disconnected":
      return voiceEventSchema.parse({
        ...envelope,
        type: "session_disconnected",
      });
    case "error":
      return voiceEventSchema.parse({
        ...envelope,
        type: "provider_error",
        category: "provider_unavailable",
        message: "Relay reported an error",
      });
    case "prompt": {
      const text = event.voicePrompt.trim();
      if (!text) return;
      return voiceEventSchema.parse({
        ...envelope,
        type: event.last ? "final_transcript" : "partial_transcript",
        text,
      });
    }
    default:
      return;
  }
}

export function relayMessage(command: z.infer<typeof voiceCommandSchema>) {
  switch (command.type) {
    case "speak":
      return {
        type: "text",
        token: command.text,
        last: true,
        interruptible: true,
      };
    case "end_session":
      return {
        type: "end",
        ...(command.reason
          ? { handoffData: JSON.stringify({ reasonCode: command.reason }) }
          : {}),
      };
    case "interrupt":
      return undefined; // Twilio itself interrupts TTS on barge-in.
  }
}

export function canonicalStreamUrl(origin: string) {
  return "wss://" + new URL(origin).host + streamPath;
}

export function validSignature(
  secret: string,
  signature: unknown,
  url: string,
  fields: Record<string, string> = {},
) {
  return (
    typeof signature === "string" &&
    /^[A-Za-z0-9+/]{27}=$/.test(signature) &&
    twilio.validateRequest(secret, signature, url, fields)
  );
}

export function validHandshake(
  origin: string,
  secret: string,
  target: string | undefined,
  signature: unknown,
) {
  if (target !== streamPath) return false;
  const url = canonicalStreamUrl(origin);
  return (
    validSignature(secret, signature, url) ||
    validSignature(secret, signature, url + "/")
  );
}
