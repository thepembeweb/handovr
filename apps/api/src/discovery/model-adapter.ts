import { analyzeTurnResultSchema } from "@handovr/contracts";
import {
  discoveryContextLimits,
  type DiscoveryModelObservation,
  discoveryInstructions,
  type DiscoveryAnalysisModel,
} from "@handovr/discovery/runtime";
import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";

export const supportedDiscoveryModel = "gpt-4.1-mini-2025-04-14";

const wireSchema = zodToJsonSchema(analyzeTurnResultSchema, {
  target: "openAi",
  $refStrategy: "none",
});
delete wireSchema.$schema;

const usageSchema = z.object({
  input_tokens: z.number().int().nonnegative(),
  output_tokens: z
    .number()
    .int()
    .min(1)
    .max(discoveryContextLimits.outputTokens),
  input_tokens_details: z
    .object({
      cached_tokens: z.number().int().nonnegative(),
    })
    .optional(),
});
const responseSchema = z.object({
  status: z.literal("completed"),
  output: z.tuple([
    z.object({
      type: z.literal("message"),
      role: z.literal("assistant"),
      content: z.tuple([
        z.object({
          type: z.literal("output_text"),
          text: z
            .string()
            .min(1)
            .max(discoveryContextLimits.outputTokens * 12),
        }),
      ]),
    }),
  ]),
  usage: usageSchema.optional(),
});
const recordSchema = z.record(z.unknown());

// OpenAI strict output requires optional fields to be nullable and present on
// the wire. Restore their canonical omitted form without stripping extra keys.
function canonicalProposal(value: unknown): unknown {
  const parsed = recordSchema.safeParse(value);
  if (!parsed.success) return value;
  const record = parsed.data;
  if (record.callerIntent === null) delete record.callerIntent;
  for (const [name, field] of [
    ["newClaims", "uncertainty"],
    ["coverageUpdates", "reason"],
  ] as const) {
    const list = record[name];
    if (!Array.isArray(list)) continue;
    record[name] = list.map((item: unknown) => {
      const props = recordSchema.safeParse(item);
      if (!props.success || props.data[field] !== null) return item;
      delete props.data[field];
      return props.data;
    });
  }
  return record;
}

export function discoveryRequestBody(
  context: Parameters<DiscoveryAnalysisModel["analyzeTurn"]>[0],
  modelId = supportedDiscoveryModel,
) {
  return JSON.stringify({
    model: modelId,
    instructions: discoveryInstructions,
    input: [{ role: "user", content: JSON.stringify(context.data) }],
    text: {
      format: {
        type: "json_schema",
        name: "analyze_turn",
        strict: true,
        schema: wireSchema,
      },
    },
    max_output_tokens: discoveryContextLimits.outputTokens,
    store: false,
    tools: [],
  });
}

// Bound the decompressed transport envelope before synchronous JSON decoding.
const maxResponseBytes = 128 * 1024;

async function readResponse(
  response: Response,
  signal: AbortSignal,
  onFirstChunk: () => void,
) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = "";
  let complete = false;
  const cancel = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) {
        complete = true;
        return body + decoder.decode();
      }
      if (bytes === 0 && chunk.value.byteLength > 0) onFirstChunk();
      bytes += chunk.value.byteLength;
      if (bytes > maxResponseBytes) return;
      body += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!complete) cancel();
    reader.releaseLock();
  }
}

export function openAiDiscoveryModel(
  settings: { apiKey: string; model?: string; timeoutMs?: number },
  transport: typeof fetch = fetch,
): DiscoveryAnalysisModel {
  const modelId = settings.model ?? supportedDiscoveryModel;
  return {
    modelId,
    async analyzeTurn(context, cancellation, observe) {
      const started = performance.now();
      const report = (
        event: DiscoveryModelObservation["event"],
        details?: Pick<DiscoveryModelObservation, "diagnostic" | "httpStatus">,
      ) => {
        try {
          observe?.({
            event,
            elapsedMs: performance.now() - started,
            ...details,
          });
        } catch {
          // Diagnostics cannot change the model outcome.
        }
      };
      // Durable voice already has the executor deadline. The optional timeout
      // is for direct, standalone adapter use.
      const timeout =
        settings.timeoutMs === undefined
          ? undefined
          : AbortSignal.timeout(settings.timeoutMs);
      const signal = timeout
        ? AbortSignal.any([cancellation, timeout])
        : cancellation;
      const aborted = () => ({
        ok: false as const,
        category:
          timeout && signal.reason === timeout.reason
            ? ("timeout" as const)
            : ("cancelled" as const),
      });
      report("adapter_entered");
      if (signal.aborted) return aborted();
      const invalidEnvelope = () => {
        report("model_diagnostic", { diagnostic: "invalid_envelope" });
        return { ok: false as const, category: "invalid_output" as const };
      };
      try {
        const body = discoveryRequestBody(context, modelId);
        signal.throwIfAborted();
        const pending = transport("https://api.openai.com/v1/responses", {
          method: "POST",
          headers: {
            authorization: "Bearer " + settings.apiKey,
            "content-type": "application/json",
          },
          redirect: "error",
          signal,
          body,
        });
        report("http_submitted");
        const response = await pending;
        if (signal.aborted) {
          void response.body?.cancel().catch(() => undefined);
          return aborted();
        }
        report("http_headers", { httpStatus: response.status });
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          const limited = response.status === 429;
          report("model_diagnostic", {
            diagnostic: limited ? "rate_limit" : "provider_rejection",
          });
          return {
            ok: false,
            category: limited ? "rate_limit" : "provider_unavailable",
          };
        }
        const raw = await readResponse(response, signal, () =>
          report("http_body_started"),
        );
        if (signal.aborted) return aborted();
        if (raw === undefined) return invalidEnvelope();
        report("http_body_completed");
        let payload: unknown;
        try {
          payload = JSON.parse(raw);
        } catch {
          return invalidEnvelope();
        }
        report("response_parsed");
        const counts = usageSchema.safeParse(
          recordSchema.safeParse(payload).data?.usage,
        ).data;
        const cached = Math.min(
          counts?.input_tokens ?? 0,
          counts?.input_tokens_details?.cached_tokens ?? 0,
        );
        const usage = counts && {
          inputTokens: counts.input_tokens,
          outputTokens: counts.output_tokens,
          ...(modelId === supportedDiscoveryModel
            ? {
                estimatedMicroUsd:
                  (counts.input_tokens - cached) * 0.4 +
                  cached * 0.1 +
                  counts.output_tokens * 1.6,
              }
            : {}),
        };
        const parsed = responseSchema.safeParse(payload);
        if (!parsed.success)
          return { ...invalidEnvelope(), ...(usage && { usage }) };
        const invalidProposal = () => {
          report("model_diagnostic", { diagnostic: "invalid_proposal" });
          return {
            ok: false as const,
            category: "invalid_output" as const,
            usage,
          };
        };
        const content = parsed.data.output[0].content[0].text;
        let proposal: unknown;
        try {
          proposal = JSON.parse(content);
        } catch {
          return invalidProposal();
        }
        const validated = analyzeTurnResultSchema.safeParse(
          canonicalProposal(proposal),
        );
        report("proposal_schema_checked");
        return validated.success
          ? { ok: true, value: validated.data, usage }
          : invalidProposal();
      } catch {
        if (signal.aborted) return aborted();
        report("model_diagnostic", { diagnostic: "transport_failure" });
        return { ok: false, category: "provider_unavailable" };
      }
    },
  };
}
