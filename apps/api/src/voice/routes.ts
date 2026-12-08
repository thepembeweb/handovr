import type { FastifyInstance, FastifyReply } from "fastify";
import twilio from "twilio";
import { z } from "zod";
import { invitationDigits } from "./invitation.js";
import { canonicalStreamUrl, validSignature } from "./protocol.js";
import {
  accountSid,
  callbackId,
  callSid,
  type VoiceSettings,
} from "./settings.js";
import type { VoiceRepository } from "./store.js";

const root = "/api/voice/";
const VoiceResponse = twilio.twiml.VoiceResponse;
const common = z.object({ AccountSid: accountSid, CallSid: callSid });
const fields = z.record(z.string().max(1500));
const callStatus = z.enum([
  "queued",
  "initiated",
  "ringing",
  "in-progress",
  "completed",
  "busy",
  "no-answer",
  "canceled",
  "failed",
]);
const terminalStatus = {
  completed: ["completed", "completed"],
  busy: ["interrupted", "interruption"],
  "no-answer": ["interrupted", "interruption"],
  canceled: ["cancelled", "cancelled"],
  failed: ["failed", "provider_error"],
} as const;

function sayAndHangup(message: string) {
  const response = new VoiceResponse();
  response.say(message);
  response.hangup();
  return response;
}

function xml(
  reply: FastifyReply,
  response: InstanceType<typeof VoiceResponse>,
) {
  return reply
    .header("cache-control", "no-store")
    .type("text/xml; charset=utf-8")
    .send(response.toString());
}

function gather(
  origin: string,
  stage: "admission" | "consent",
  step: string,
  message: string,
) {
  const response = new VoiceResponse();
  response
    .gather({
      action: origin + root + stage + "?step=" + step,
      method: "POST",
      input: ["dtmf"],
      numDigits: stage === "admission" ? invitationDigits : 1,
      finishOnKey: "#",
      actionOnEmptyResult: true,
      timeout: 10,
    })
    .say(message);
  response.hangup();
  return response;
}

const disclosure =
  "You will speak with an AI interviewer. We transcribe the conversation to discover how your work process operates. Use synthetic examples only. Press one to accept and begin, or press two to decline. During the interview, press nine to withdraw consent and stop. You can also hang up at any time.";
const genericFailure =
  "Handovr could not start the interview. Please contact your organiser.";

export function addVoiceRoutes(
  app: FastifyInstance,
  config: VoiceSettings,
  store: VoiceRepository,
) {
  const origin = config.PUBLIC_BASE_URL;

  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string", bodyLimit: 8192 },
    (_request, raw, done) => {
      try {
        if (typeof raw !== "string" || /%(?![0-9a-f]{2})/i.test(raw))
          throw Error();
        const params = new URLSearchParams(raw);
        const values = Object.create(null) as Record<string, string>;
        let count = 0;
        for (const [key, value] of params) {
          if (
            !/^[a-zA-Z0-9_]{1,64}$/.test(key) ||
            Object.hasOwn(values, key) ||
            ["__proto__", "constructor", "prototype"].includes(key) ||
            ++count > 90
          )
            throw Error();
          values[key] = value;
        }
        done(null, values);
      } catch {
        done(
          Object.assign(new Error("Invalid form payload"), { statusCode: 400 }),
        );
      }
    },
  );

  for (const action of [
    "inbound",
    "admission",
    "consent",
    "status",
    "end",
  ] as const) {
    const path = root + action;
    const expectsStep = action === "admission" || action === "consent";
    app.post(path, { bodyLimit: 8192 }, async (request, reply) => {
      const target = request.raw.url ?? "";
      const step = expectsStep
        ? callbackId.safeParse(target.slice(path.length + 6))
        : undefined;
      if (
        target !== path + (step?.success ? "?step=" + step.data : "") ||
        (expectsStep && !step?.success)
      ) {
        return reply.code(400).send();
      }
      const payload = fields.safeParse(request.body);
      if (!payload.success) return reply.code(400).send();
      const signatureValid = validSignature(
        config.TWILIO_AUTH_TOKEN,
        request.headers["x-twilio-signature"],
        origin + target,
        payload.data,
      );
      app.log.info({
        event: "voice_signature",
        action,
        accepted: signatureValid,
      });
      if (!signatureValid) return reply.code(403).send();
      const identity = common.safeParse(payload.data);
      if (!identity.success) return reply.code(400).send();
      if (identity.data.AccountSid !== config.TWILIO_ACCOUNT_SID)
        return reply.code(403).send();
      const { CallSid: sid } = identity.data;
      try {
        if (action === "inbound" || action === "admission") {
          if (
            action === "inbound" &&
            payload.data.To !== config.TWILIO_PHONE_NUMBER
          )
            return reply.code(403).send();
          const result =
            action === "inbound"
              ? await store.inbound(sid)
              : await store.admit(sid, step!.data!, payload.data.Digits ?? "");
          app.log.info({
            event: action === "inbound" ? "voice_inbound" : "voice_admission",
            outcome: result.kind,
          });
          if (result.kind === "denied")
            return xml(reply, sayAndHangup(genericFailure));
          if (result.kind === "consent")
            return xml(
              reply,
              gather(origin, "consent", result.step, disclosure),
            );
          return xml(
            reply,
            gather(
              origin,
              "admission",
              result.step,
              result.kind === "initial"
                ? "Welcome to Handovr. Enter your twelve digit invitation code."
                : "That code could not be accepted. Enter your twelve digit invitation code.",
            ),
          );
        }
        if (action === "consent") {
          const result = await store.consent(
            sid,
            step!.data!,
            payload.data.Digits === "1",
          );
          app.log.info({ event: "voice_consent", outcome: result.kind });
          if (result.kind !== "connect")
            return xml(
              reply,
              sayAndHangup("The interview did not start. Goodbye."),
            );
          const response = new VoiceResponse();
          const connect = response.connect({
            action: origin + root + "end",
            method: "POST",
          });
          // Twilio documents an enum; the SDK still declares the legacy boolean.
          const relayOptions = {
            url: canonicalStreamUrl(origin),
            dtmfDetection: true,
            interruptible: "speech",
            reportInputDuringAgentSpeech: "any",
          } as const;
          const relay = connect.conversationRelay(
            relayOptions as unknown as NonNullable<
              Parameters<typeof connect.conversationRelay>[0]
            >,
          );
          relay.parameter({ name: "binding", value: result.step });
          response.hangup();
          return xml(reply, response);
        }
        if (action === "end") {
          await store.end(sid, "interrupted", "interruption");
          return xml(
            reply,
            sayAndHangup("Your Handovr interview has ended. Thank you."),
          );
        }
        const status = callStatus.safeParse(payload.data.CallStatus);
        const duration = z
          .string()
          .regex(/^[0-9]{1,8}$/)
          .transform(Number)
          .optional()
          .safeParse(payload.data.CallDuration);
        if (!status.success || !duration.success) return reply.code(400).send();
        if (Object.hasOwn(terminalStatus, status.data)) {
          const [state, reason] =
            terminalStatus[status.data as keyof typeof terminalStatus];
          await store.end(sid, state, reason, undefined, duration.data);
        }
        return reply.code(204).send();
      } catch {
        app.log.error({ event: "voice_webhook_failure", action });
        if (action === "status") return reply.code(503).send();
        return xml(reply, sayAndHangup(genericFailure));
      }
    });
  }
}
