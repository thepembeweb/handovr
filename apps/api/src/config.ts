import { resolveOpenAiProfile } from "@handovr/contracts";
import { z } from "zod";
import {
  packagedVoiceRuntimeSeconds,
  voiceSettingsSchema,
  ttl,
} from "./voice/settings.js";

const studioSettingsSchema = z.object({
  STUDIO_ORIGIN: z
    .string()
    .url()
    .refine((value) => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      return (
        url.origin === value &&
        (url.protocol === "https:" ||
          (url.protocol === "http:" &&
            ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
      );
    }, "Use the canonical Studio origin"),
  DATABASE_URL: z
    .string()
    .url()
    .refine((value) => /^postgres(ql)?:\/\//.test(value)),
  INVITATION_TTL_SECONDS: ttl,
});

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
    studio: studioSettingsSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (
      value.studio &&
      value.voice &&
      value.studio.DATABASE_URL !== value.voice.DATABASE_URL
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["studio"],
        message: "Studio and Voice must share the canonical database",
      });
    }
    if (value.NODE_ENV === "production" && value.studio) {
      const db = URL.canParse(value.studio.DATABASE_URL)
        ? new URL(value.studio.DATABASE_URL)
        : undefined;
      if (
        !value.studio.STUDIO_ORIGIN.startsWith("https://") ||
        !db ||
        !/-pooler\.[^.]+(?:\.[^.]+)*\.neon\.tech$/.test(db.hostname) ||
        db.searchParams.get("sslmode") !== "verify-full"
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["studio"],
          message:
            "Production Studio requires HTTPS and the pooled Neon URL with sslmode=verify-full",
        });
      }
    }
    if (
      value.INTERVIEW_DEFAULT_DURATION_SECONDS >
      value.INTERVIEW_MAX_DURATION_SECONDS
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Default duration must not exceed maximum duration",
      });
    }
    if (value.NODE_ENV === "production" && value.voice) {
      for (const [workload, selector] of [
        ["discovery", "OPENAI_DISCOVERY_PROFILE"],
        ["artifact", "OPENAI_ARTIFACT_PROFILE"],
      ] as const) {
        const profile = value.voice[selector];
        if (
          profile !== undefined &&
          resolveOpenAiProfile(workload, profile).acceptance ===
            "evaluation_only"
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["voice", selector],
            message: "OpenAI profile " + profile + " is evaluation-only",
          });
        }
      }
      if (URL.canParse(value.voice.DATABASE_URL)) {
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
  const studioEnabled = z
    .enum(["true", "false"])
    .default("false")
    .parse(input.STUDIO_ENABLED);
  const environment = environmentSchema.parse({
    ...input,
    NODE_ENV: input.VERCEL === "1" ? "production" : input.NODE_ENV,
    voice: enabled === "true" ? input : undefined,
    studio: studioEnabled === "true" ? input : undefined,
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
