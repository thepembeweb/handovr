import { z } from "zod";
import {
  domainIdSchema,
  idempotencyKeySchema,
  timestampSchema,
} from "./common.js";

export const jobTypeSchema = z.enum([
  "generate_artifacts",
  "retry_delivery",
  "cleanup",
]);
export const jobStatusSchema = z.enum([
  "pending",
  "leased",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);
export const durableJobSchema = z.object({
  id: domainIdSchema,
  type: jobTypeSchema,
  status: jobStatusSchema,
  subjectId: domainIdSchema,
  idempotencyKey: idempotencyKeySchema,
  attemptCount: z.number().int().nonnegative().safe(),
  maxAttempts: z.number().int().positive().safe(),
  retryPolicy: z.object({
    maxAttempts: z.number().int().positive(),
    backoffMs: z.number().int().nonnegative(),
  }),
  leaseOwner: z.string().max(128).optional(),
  leaseToken: z.string().min(8).max(128).optional(),
  leaseExpiresAt: timestampSchema.optional(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export const executionEventSchema = z.object({
  id: domainIdSchema,
  jobId: domainIdSchema,
  type: z.enum([
    "claimed",
    "started",
    "progress",
    "succeeded",
    "failed",
    "retried",
  ]),
  timestamp: timestampSchema,
  message: z.string().optional(),
});
export const usageEventSchema = z.object({
  id: domainIdSchema,
  projectId: domainIdSchema,
  interviewId: domainIdSchema.optional(),
  provider: z.enum(["openai", "twilio"]),
  kind: z.string().min(1),
  units: z.number().nonnegative(),
  timestamp: timestampSchema,
});
