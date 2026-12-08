import { z } from "zod";

export const domainIdSchema = z
  .string()
  .regex(
    /^[A-Za-z][A-Za-z0-9_-]*:[A-Za-z0-9][A-Za-z0-9_-]*$/,
    "Identifiers must use the form entity:id",
  );
export type DomainId = z.infer<typeof domainIdSchema>;

export const timestampSchema = z.string().datetime({ offset: true });
export type Timestamp = z.infer<typeof timestampSchema>;
export const revisionSchema = z.number().int().nonnegative().safe();
export type Revision = z.infer<typeof revisionSchema>;
export const correlationIdSchema = z.string().min(8).max(128);
export type CorrelationId = z.infer<typeof correlationIdSchema>;
export const idempotencyKeySchema = z.string().min(8).max(128);

export const errorCodeSchema = z.enum([
  "INVALID_INPUT",
  "NOT_FOUND",
  "CONFLICT",
  "FORBIDDEN",
  "UNAUTHORIZED",
  "RATE_LIMITED",
  "PROVIDER_TIMEOUT",
  "PROVIDER_INVALID_OUTPUT",
  "PROVIDER_UNAVAILABLE",
  "INTERNAL_ERROR",
]);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const structuredErrorSchema = z.object({
  code: errorCodeSchema,
  message: z.string(),
  correlationId: correlationIdSchema.optional(),
  details: z.record(z.unknown()).optional(),
});
export type StructuredError = z.infer<typeof structuredErrorSchema>;

export const paginationSchema = z.object({
  page: z.number().int().positive().default(1),
  pageSize: z.number().int().positive().max(100).default(20),
});
