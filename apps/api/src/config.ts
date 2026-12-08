import { z } from "zod";

export const environmentSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(3001),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  DATABASE_URL: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  INTERVIEW_DEFAULT_DURATION_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(900),
  INTERVIEW_MAX_DURATION_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(1800),
});

export type Environment = z.infer<typeof environmentSchema>;
export function loadEnvironment(
  input: NodeJS.ProcessEnv = process.env,
): Environment {
  return environmentSchema.parse(input);
}
