import {
  analyzeTurnResultSchema,
  legacyDiscoveryProfile,
  legacyOpenAiModel,
  resolveOpenAiProfile,
  type OpenAiProfileId,
} from "@handovr/contracts";
import {
  discoveryAbort,
  discoveryContextLimits,
  type DiscoveryModelObservation,
  discoveryInstructions,
  type DiscoveryAnalysisModel,
} from "@handovr/discovery/runtime";
import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";
import {
  openAiProfileRequestOptions,
  openAiStructuredEnvelope,
  readOpenAiResponseAccounting,
  resolveOpenAiTransport,
  type OpenAiPricingObserver,
} from "./openai-responses.js";

export const supportedDiscoveryModel = legacyOpenAiModel;

const wireSchema = zodToJsonSchema(analyzeTurnResultSchema, {
  target: "openAi",
  $refStrategy: "none",
});
delete wireSchema.$schema;

export const maxDiscoveryProposalBytes =
  discoveryContextLimits.outputTokens * 12;
export const readDiscoveryProposalText = openAiStructuredEnvelope(
  maxDiscoveryProposalBytes,
);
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

export function parseDiscoveryProposal(
  content: string,
  checked: (valid: boolean) => void,
) {
  let proposal: unknown;
  try {
    proposal = JSON.parse(content);
  } catch {
    return;
  }
  const result = analyzeTurnResultSchema.safeParse(canonicalProposal(proposal));
  checked(result.success);
  return result.data;
}

export function discoveryRequestBody(
  context: Parameters<DiscoveryAnalysisModel["analyzeTurn"]>[0],
  profileId: OpenAiProfileId = legacyDiscoveryProfile,
) {
  return buildRequest(context, resolveOpenAiProfile("discovery", profileId));
}

function buildRequest(
  context: Parameters<DiscoveryAnalysisModel["analyzeTurn"]>[0],
  profile: ReturnType<typeof resolveOpenAiProfile>,
) {
  return JSON.stringify({
    model: profile.modelId,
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
    ...openAiProfileRequestOptions(profile),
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
  settings: {
    apiKey: string;
    profile?: OpenAiProfileId | undefined;
    requireCompleteUsageReceipt?: boolean;
  },
  transport?: typeof fetch,
  observePricing?: OpenAiPricingObserver,
): DiscoveryAnalysisModel {
  const profile = resolveOpenAiProfile(
    "discovery",
    settings.profile === undefined ? legacyDiscoveryProfile : settings.profile,
  );
  const send = resolveOpenAiTransport(profile.id, transport);
  return {
    modelId: profile.modelId,
    modelProfileId: profile.id,
    async analyzeTurn(context, signal, observe, isExecutionActive) {
      const started = performance.now();
      const report = (
        event: DiscoveryModelObservation["event"],
        details?: Pick<
          DiscoveryModelObservation,
          "diagnostic" | "httpStatus" | "providerCompleted"
        >,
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
      const isActive = () => (isExecutionActive?.() ?? true) && !signal.aborted;
      const aborted = () => ({
        ok: false as const,
        category:
          signal.reason === discoveryAbort.model_deadline ||
          signal.reason === discoveryAbort.runtime_deadline
            ? ("timeout" as const)
            : ("cancelled" as const),
      });
      report("adapter_entered");
      if (!isActive()) return aborted();
      const invalidEnvelope = () => {
        report("model_diagnostic", { diagnostic: "invalid_envelope" });
        return { ok: false as const, category: "invalid_output" as const };
      };
      try {
        const request: RequestInit = {
          method: "POST",
          headers: {
            authorization: "Bearer " + settings.apiKey,
            "content-type": "application/json",
          },
          redirect: "error",
          signal,
          body: buildRequest(context, profile),
        };
        if (!isActive()) return aborted();
        const pending = send("https://api.openai.com/v1/responses", request);
        report("http_submitted");
        const response = await pending;
        if (!isActive()) {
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
        if (!isActive()) return aborted();
        if (raw === undefined) return invalidEnvelope();
        report("http_body_completed");
        let payload: unknown;
        try {
          payload = JSON.parse(raw);
        } catch {
          return invalidEnvelope();
        }
        const { usage, accounting, acceptsMetadata, providerCompleted } =
          readOpenAiResponseAccounting(
            payload,
            profile,
            discoveryContextLimits.outputTokens,
            observePricing,
            settings.requireCompleteUsageReceipt,
          );
        report("response_parsed", { providerCompleted });
        const content = readDiscoveryProposalText(payload, profile);
        if (!acceptsMetadata || content === undefined)
          return { ...invalidEnvelope(), usage, accounting };
        const invalidProposal = () => {
          report("model_diagnostic", { diagnostic: "invalid_proposal" });
          return {
            ok: false as const,
            category: "invalid_output" as const,
            usage,
            accounting,
          };
        };
        const validated = parseDiscoveryProposal(content, () =>
          report("proposal_schema_checked"),
        );
        return validated
          ? { ok: true, value: validated, usage, accounting }
          : invalidProposal();
      } catch {
        if (!isActive()) return aborted();
        report("model_diagnostic", { diagnostic: "transport_failure" });
        return { ok: false, category: "provider_unavailable" };
      }
    },
  };
}
