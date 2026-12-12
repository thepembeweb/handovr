import {
  artifactModelProfileIdSchema,
  discoveryModelProfileIdSchema,
  legacyArtifactProfile,
  legacyDiscoveryProfile,
  legacyOpenAiModel,
} from "@handovr/contracts";
import { z } from "zod";
import { releaseModelPilotSlot } from "../discovery/release-model-pilot.js";

export const callSid = z.string().regex(/^CA[0-9a-f]{32}$/i);
export const accountSid = z.string().regex(/^AC[0-9a-f]{32}$/i);
export const sessionSid = z.string().regex(/^VX[0-9a-f]{32}$/i);
export const ttl = z.coerce.number().int().min(60).max(1800).default(1800);
export const secret = z.string().min(43).max(256);
export const packagedVoiceRuntimeSeconds = 300;
export const generationDispatchPath = "/api/internal/artifact-dispatch";
export const generationFunctionDurationSeconds = 120;
export const artifactResponseReserveMs = 5000;
export const artifactCompletionReserveMs = 15000;
const positiveSeconds = z.coerce.number().int().min(1).max(1800);

const httpsOrigin = z
  .string()
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return url.protocol === "https:" && value === url.origin && !url.port;
  }, "Use a canonical HTTPS origin without a port, credentials or path");

export const voiceDiscoveryModeSchema = z.enum(["m1", "durable"]).default("m1");

const openAiDeployment = z.object({
  OPENAI_MODEL: z.literal(legacyOpenAiModel).optional(),
  OPENAI_DISCOVERY_PROFILE: discoveryModelProfileIdSchema.optional(),
  OPENAI_ARTIFACT_PROFILE: artifactModelProfileIdSchema.optional(),
  VOICE_DISCOVERY_MODE: voiceDiscoveryModeSchema,
});

function validateOpenAiDeployment(
  value: z.infer<typeof openAiDeployment>,
  ctx: z.RefinementCtx,
) {
  for (const [key, legacy] of [
    ["OPENAI_DISCOVERY_PROFILE", legacyDiscoveryProfile],
    ["OPENAI_ARTIFACT_PROFILE", legacyArtifactProfile],
  ] as const) {
    const profile = value[key];
    if (profile === undefined || profile === legacy) continue;
    if (value.OPENAI_MODEL !== undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: "Remove OPENAI_MODEL before configuring a replacement profile",
      });
    if (value.VOICE_DISCOVERY_MODE !== "durable")
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: "Replacement profiles require durable discovery mode",
      });
  }
}

export const openAiDeploymentSchema = openAiDeployment.superRefine(
  validateOpenAiDeployment,
);

export const voiceSettingsSchema = z
  .object({
    PUBLIC_BASE_URL: httpsOrigin,
    DATABASE_URL: z
      .string()
      .url()
      .refine((value) => /^postgres(ql)?:\/\//.test(value)),
    TWILIO_ACCOUNT_SID: accountSid,
    TWILIO_AUTH_TOKEN: z.string().min(16),
    TWILIO_PHONE_NUMBER: z.string().regex(/^\+[1-9]\d{7,14}$/),
    OPENAI_API_KEY: z.string().min(1),
    ...openAiDeployment.shape,
    INVITATION_VERIFIER_SECRET: secret,
    INVITATION_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(5),
    DEPLOYMENT_SESSION_MAX_SECONDS: positiveSeconds.default(240),
    VOICE_RUNTIME_MAX_SECONDS: positiveSeconds,
    VOICE_RUNTIME_RESERVE_SECONDS: z.coerce
      .number()
      .int()
      .min(15)
      .max(180)
      .default(60),
    VOICE_SILENCE_SECONDS: positiveSeconds.default(45),
    VOICE_MAX_MODEL_REQUESTS: z.coerce
      .number()
      .int()
      .min(1)
      .max(40)
      .default(16),
    VOICE_ELIGIBILITY_CHECK_MS: z.coerce
      .number()
      .int()
      .min(100)
      .max(2000)
      .default(500),
    OPENAI_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(250)
      .max(15000)
      .default(6500),
    CRON_SECRET: secret,
    ARTIFACT_GENERATION_ENABLED: z.enum(["true", "false"]).optional(),
    ARTIFACT_MODEL_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(95000)
      .optional(),
    ARTIFACT_MAX_INPUT_BYTES: z.coerce
      .number()
      .int()
      .min(4096)
      .max(96000)
      .optional(),
    ARTIFACT_MAX_OUTPUT_TOKENS: z.coerce
      .number()
      .int()
      .min(256)
      .max(8000)
      .optional(),
    ARTIFACT_MAX_RUNTIME_MS: z.coerce
      .number()
      .int()
      .min(20000)
      .max(generationFunctionDurationSeconds * 1000 - artifactResponseReserveMs)
      .optional(),
  })
  .superRefine((value, ctx) => {
    validateOpenAiDeployment(value, ctx);
    for (const key of [
      "OPENAI_DISCOVERY_PROFILE",
      "OPENAI_ARTIFACT_PROFILE",
    ] as const) {
      const profile = value[key];
      if (profile !== undefined && releaseModelPilotSlot(profile))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: "OpenAI profile " + profile + " is offline-only",
        });
    }
    if (
      value.ARTIFACT_MAX_RUNTIME_MS !== undefined &&
      value.ARTIFACT_MODEL_TIMEOUT_MS !== undefined &&
      value.ARTIFACT_MODEL_TIMEOUT_MS + artifactCompletionReserveMs >
        value.ARTIFACT_MAX_RUNTIME_MS
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ARTIFACT_MODEL_TIMEOUT_MS"],
        message:
          "Provider timeout and completion reserve must fit the artifact worker budget",
      });
    }
    if (
      value.ARTIFACT_GENERATION_ENABLED === "true" &&
      value.VOICE_DISCOVERY_MODE !== "durable"
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ARTIFACT_GENERATION_ENABLED"],
        message: "Artifact dispatch requires durable discovery mode",
      });
    }
    if (
      value.VOICE_RUNTIME_MAX_SECONDS <=
      value.VOICE_RUNTIME_RESERVE_SECONDS + 10
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["VOICE_RUNTIME_MAX_SECONDS"],
        message:
          "Runtime must cover the reserve and at least ten seconds of live time",
      });
    }
  });

export type VoiceSettings = z.infer<typeof voiceSettingsSchema>;
export const disclosureVersion = "m1-en-1";
export const streamPath = "/api/voice/stream";
export const callbackId = z.string().uuid();

export function effectiveSessionSeconds(
  config: VoiceSettings,
  requestedSeconds: number,
  interviewMaximum: number,
  setupElapsedMs = 0,
) {
  const infrastructureRemaining =
    config.VOICE_RUNTIME_MAX_SECONDS -
    config.VOICE_RUNTIME_RESERVE_SECONDS -
    setupElapsedMs / 1000;
  return Math.max(
    0,
    Math.min(
      requestedSeconds,
      interviewMaximum,
      config.DEPLOYMENT_SESSION_MAX_SECONDS,
      infrastructureRemaining,
    ),
  );
}
