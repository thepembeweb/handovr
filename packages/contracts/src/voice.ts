import { z } from "zod";
import { domainIdSchema, timestampSchema } from "./common.js";

export const voiceEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("session_connected"),
    sessionId: domainIdSchema,
    interviewId: domainIdSchema,
    sequence: z.number().int().nonnegative(),
    eventId: domainIdSchema,
    timestamp: timestampSchema,
  }),
  z.object({
    type: z.literal("partial_transcript"),
    sessionId: domainIdSchema,
    interviewId: domainIdSchema,
    sequence: z.number().int(),
    eventId: domainIdSchema,
    text: z.string(),
    timestamp: timestampSchema,
  }),
  z.object({
    type: z.literal("final_transcript"),
    sessionId: domainIdSchema,
    interviewId: domainIdSchema,
    sequence: z.number().int(),
    eventId: domainIdSchema,
    text: z.string().min(1),
    timestamp: timestampSchema,
  }),
  z.object({
    type: z.literal("interruption"),
    sessionId: domainIdSchema,
    interviewId: domainIdSchema,
    sequence: z.number().int(),
    eventId: domainIdSchema,
    timestamp: timestampSchema,
  }),
  z.object({
    type: z.literal("session_disconnected"),
    sessionId: domainIdSchema,
    interviewId: domainIdSchema,
    sequence: z.number().int(),
    eventId: domainIdSchema,
    reason: z.string().optional(),
    timestamp: timestampSchema,
  }),
  z.object({
    type: z.literal("provider_error"),
    sessionId: domainIdSchema,
    interviewId: domainIdSchema,
    sequence: z.number().int(),
    eventId: domainIdSchema,
    category: z.enum([
      "timeout",
      "invalid_output",
      "rate_limit",
      "provider_unavailable",
    ]),
    message: z.string(),
    timestamp: timestampSchema,
  }),
  z.object({
    type: z.literal("terminal_status"),
    sessionId: domainIdSchema,
    interviewId: domainIdSchema,
    sequence: z.number().int(),
    eventId: domainIdSchema,
    status: z.enum(["completed", "failed", "cancelled", "interrupted"]),
    timestamp: timestampSchema,
  }),
]);

export const voiceCommandSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("speak"),
    sessionId: domainIdSchema,
    interviewId: domainIdSchema,
    text: z.string().min(1),
    sequence: z.number().int().nonnegative(),
    commandId: domainIdSchema,
  }),
  z.object({
    type: z.literal("interrupt"),
    sessionId: domainIdSchema,
    interviewId: domainIdSchema,
    sequence: z.number().int().nonnegative(),
    commandId: domainIdSchema,
  }),
  z.object({
    type: z.literal("end_session"),
    sessionId: domainIdSchema,
    interviewId: domainIdSchema,
    sequence: z.number().int().nonnegative(),
    commandId: domainIdSchema,
    reason: z.string().optional(),
  }),
]);
