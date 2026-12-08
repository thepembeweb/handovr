import { randomBytes, randomUUID } from "node:crypto";
import twilio from "twilio";
import { voiceSettingsSchema } from "../src/voice/settings.js";

export const origin = "https://handovr-voice.example";
export const config = voiceSettingsSchema.parse({
  PUBLIC_BASE_URL: origin,
  DATABASE_URL: "postgresql://localhost/handovr_m1",
  TWILIO_ACCOUNT_SID: "AC" + "a".repeat(32),
  TWILIO_AUTH_TOKEN: "test-auth-token-for-twilio",
  TWILIO_PHONE_NUMBER: "+15550101234",
  OPENAI_API_KEY: "fixture",
  INVITATION_VERIFIER_SECRET: "synthetic-fixture-key-".repeat(3),
  VOICE_RUNTIME_MAX_SECONDS: 300,
  CRON_SECRET: "synthetic-job-key-".repeat(3),
});

export function sid(prefix: "CA" | "VX" = "CA") {
  return prefix + randomBytes(16).toString("hex");
}

export function signedForm(
  path: string,
  values: Record<string, string>,
  signatureOrigin = origin,
) {
  return {
    method: "POST" as const,
    url: path,
    payload: new URLSearchParams(values).toString(),
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-twilio-signature": signature(signatureOrigin + path, values),
    },
  };
}

export function signature(url: string, values: Record<string, string> = {}) {
  return twilio.getExpectedTwilioSignature(
    config.TWILIO_AUTH_TOKEN,
    url,
    values,
  );
}

export function setup(
  callSid: string,
  sessionId: string,
  binding: string = randomUUID(),
) {
  return {
    type: "setup",
    accountSid: config.TWILIO_ACCOUNT_SID,
    callSid,
    sessionId,
    direction: "inbound",
    customParameters: { binding },
  };
}
