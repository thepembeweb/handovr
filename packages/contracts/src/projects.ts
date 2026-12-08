import { z } from "zod";
import { domainIdSchema, timestampSchema, revisionSchema } from "./common.js";
import { participantSchema } from "./identity.js";

export const projectStatusSchema = z.enum([
  "draft",
  "active",
  "paused",
  "completed",
  "archived",
]);
export const projectObjectiveSchema = z.object({
  statement: z.string().min(1).max(2000),
  successCriteria: z.array(z.string()).default([]),
});
export const projectSchema = z.object({
  id: domainIdSchema,
  name: z.string().min(1).max(160),
  objective: projectObjectiveSchema,
  discoveryProfileId: z.literal("business-process-v1"),
  status: projectStatusSchema,
  creatorId: domainIdSchema,
  participants: z.array(participantSchema).default([]),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  revision: revisionSchema,
});
export type Project = z.infer<typeof projectSchema>;

export const projectCreationRequestSchema = z.object({
  name: z.string().min(1).max(160),
  objective: projectObjectiveSchema,
  participantDisplayName: z.string().min(1).max(120),
});
