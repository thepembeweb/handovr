import { z } from "zod";
import { domainIdSchema, timestampSchema, revisionSchema } from "./common.js";

export const participantRoleSchema = z.enum([
  "knowledge_manager",
  "invited_sme",
]);
export const userContextSchema = z.object({
  userId: domainIdSchema,
  role: participantRoleSchema,
  projectIds: z.array(domainIdSchema),
});
export type AuthenticatedUserContext = z.infer<typeof userContextSchema>;

export const participantSchema = z.object({
  id: domainIdSchema,
  projectId: domainIdSchema,
  displayName: z.string().min(1).max(120),
  role: z.literal("invited_sme"),
  accountRequired: z.literal(false),
  createdAt: timestampSchema,
});
export type Participant = z.infer<typeof participantSchema>;

export const consentRecordSchema = z.object({
  participantId: domainIdSchema,
  interviewId: domainIdSchema,
  disclosureVersion: z.string().trim().min(1).max(40),
  consentedAt: timestampSchema,
  scopeAccepted: z.boolean(),
  revision: revisionSchema,
});
