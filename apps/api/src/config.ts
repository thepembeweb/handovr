import { z } from "zod";
import {
  packagedVoiceRuntimeSeconds,
  voiceSettingsSchema,
} from "./voice/settings.js";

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
    voice: voiceSettingsSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (
      value.INTERVIEW_DEFAULT_DURATION_SECONDS >
      value.INTERVIEW_MAX_DURATION_SECONDS
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Default duration must not exceed maximum duration",
      });
    }
    if (
      value.NODE_ENV === "production" &&
      value.voice &&
      URL.canParse(value.voice.DATABASE_URL)
    ) {
      const url = new URL(value.voice.DATABASE_URL);
      if (
        !/-pooler\.[^.]+(?:\.[^.]+)*\.neon\.tech$/.test(url.hostname) ||
        url.searchParams.get("sslmode") !== "verify-full"
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["voice", "DATABASE_URL"],
          message:
            "Production voice requires the pooled Neon URL with sslmode=verify-full",
        });
      }
    }
  });

export type Environment = z.infer<typeof environmentSchema>;

export function loadEnvironment(
  input: NodeJS.ProcessEnv = process.env,
  packagedMaximum = input.VERCEL === "1"
    ? packagedVoiceRuntimeSeconds
    : undefined,
): Environment {
  const enabled = z
    .enum(["true", "false"])
    .default("false")
    .parse(input.VOICE_ENABLED);
  const environment = environmentSchema.parse({
    ...input,
    NODE_ENV: input.VERCEL === "1" ? "production" : input.NODE_ENV,
    voice: enabled === "true" ? input : undefined,
  });
  if (
    packagedMaximum !== undefined &&
    (environment.voice?.VOICE_RUNTIME_MAX_SECONDS ?? 0) > packagedMaximum
  ) {
    throw new Error(
      "Voice runtime limit exceeds the bundled Vercel Function maximum",
    );
  }
  return environment;
}
