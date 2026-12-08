import { z } from "zod";
import { domainIdSchema, timestampSchema } from "./common.js";

export const speakerRoleSchema = z.enum(["user", "assistant", "system"]);
export const deliveryStatusSchema = z.enum([
  "generated",
  "pending",
  "partially_delivered",
  "confirmed_delivered",
  "failed",
]);
export const conversationTurnSchema = z.object({
  id: domainIdSchema,
  interviewId: domainIdSchema,
  projectId: domainIdSchema,
  sequence: z.number().int().positive().safe(),
  role: speakerRoleSchema,
  text: z.string().min(1),
  timestamp: timestampSchema,
  finalTranscript: z.boolean(),
  deliveryStatus: deliveryStatusSchema.optional(),
  interrupted: z.boolean().default(false),
  interruptedAt: timestampSchema.optional(),
});
export type ConversationTurn = z.infer<typeof conversationTurnSchema>;
export const eligibleSmeTurnSchema = conversationTurnSchema.extend({
  role: z.literal("user"),
  finalTranscript: z.literal(true),
});
export type EligibleSmeTurn = z.infer<typeof eligibleSmeTurnSchema>;
