import { z } from "zod";

export const environmentSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    DATABASE_URL: z.string().optional(),
    OPENAI_API_KEY: z.string().optional(),
    TWILIO_AUTH_TOKEN: z.string().optional(),
    INTERVIEW_DEFAULT_DURATION_SECONDS: z.coerce
      .number()
      .int()
      .safe()
      .positive()
      .default(900),
    INTERVIEW_MAX_DURATION_SECONDS: z.coerce
      .number()
      .int()
      .safe()
      .positive()
      .default(1800),
  })
  .refine(
    (value) =>
      value.INTERVIEW_DEFAULT_DURATION_SECONDS <=
      value.INTERVIEW_MAX_DURATION_SECONDS,
    {
      message: "Default duration must not exceed maximum duration",
    },
  );

export type Environment = z.infer<typeof environmentSchema>;
export function loadEnvironment(
  input: NodeJS.ProcessEnv = process.env,
): Environment {
  return environmentSchema.parse(input);
}
