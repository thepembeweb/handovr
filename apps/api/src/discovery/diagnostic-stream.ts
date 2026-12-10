import { resolveOpenAiProfile } from "@handovr/contracts";
import {
  discoveryContextLimits,
  type DiscoveryUsage,
} from "@handovr/discovery/runtime";
import { z } from "zod";
import {
  DiagnosticSse,
  StreamFramingError,
  streamingLimits,
} from "./diagnostic-sse.js";
import {
  maxDiscoveryProposalBytes,
  parseDiscoveryProposal,
  readDiscoveryProposalText,
} from "./model-adapter.js";
import {
  readOpenAiResponseAccounting,
  type OpenAiPricingObserver,
} from "./openai-responses.js";

export const streamStageSchema = z.enum([
  "first_sse_event",
  "first_output_text",
  "output_text_done",
  "terminal_response",
  "provider_metadata_checked",
  "proposal_validation_started",
  "diagnostic_completed",
]);
export const streamFailureSchema = z.enum([
  "stream_framing",
  "stream_limit",
  "stream_event",
  "stream_missing_terminal",
  "stream_after_terminal",
  "stream_inconsistent_output",
  "stream_failed",
  "stream_incomplete",
  "stream_refusal",
  "stream_provider_error",
]);
export const streamProviderStatusSchema = z.enum([
  "completed",
  "incomplete",
  "failed",
  "error",
]);

type ProviderStatus = z.infer<typeof streamProviderStatusSchema>;
type StreamFailure = z.infer<typeof streamFailureSchema>;
type StreamStage = z.infer<typeof streamStageSchema>;
type Accounting = ReturnType<typeof readOpenAiResponseAccounting>;

class DiagnosticStreamError extends Error {
  constructor(readonly category: StreamFailure) {
    super(category);
  }
}

function reject(category: StreamFailure): never {
  throw new DiagnosticStreamError(category);
}

export function discoveryStreamingRequestBody(nonStreamingBody: string) {
  // Add a single canonical option to the production-serialized object.
  return nonStreamingBody.slice(0, -1) + ',"stream":true}';
}

const indexSchema = z.number().int().nonnegative().safe();
const streamId = z.string().min(1).max(256);
const eventSchema = z
  .object({
    type: z.string().min(1).max(128),
    sequence_number: indexSchema,
  })
  .passthrough();
const locationSchema = z.object({
  item_id: streamId,
  output_index: indexSchema,
  content_index: indexSchema,
});
const deltaSchema = locationSchema.extend({ delta: z.string() });
const textDoneSchema = locationSchema.extend({ text: z.string() });
const itemSchema = z.object({
  id: streamId,
  type: z.enum(["message", "reasoning"]),
});
const itemEventSchema = z.object({
  output_index: indexSchema,
  item: itemSchema,
});
const responseSchema = z.object({
  id: streamId,
  object: z.literal("response"),
  model: z.unknown(),
  status: z.unknown(),
});
type Event = z.infer<typeof eventSchema>;
type Location = z.infer<typeof locationSchema>;
type Item = z.infer<typeof itemSchema>;
type Terminal =
  | { status: "error" }
  | { status: Exclude<ProviderStatus, "error">; payload: unknown };

function read<T>(schema: z.ZodType<T>, value: unknown): T {
  const checked = schema.safeParse(value);
  if (!checked.success) reject("stream_event");
  return checked.data;
}

function readEvent(name: string, data: string) {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    reject("stream_event");
  }
  const event = read(eventSchema, raw);
  if (name && name !== "message" && name !== event.type)
    reject("stream_framing");
  return event;
}

function sameLocation(a: Location, b: Location) {
  return (
    a.item_id === b.item_id &&
    a.output_index === b.output_index &&
    a.content_index === b.content_index
  );
}

type StreamObservation = {
  httpStatus?: number;
  providerStatus?: ProviderStatus;
  providerCompleted?: boolean;
  proposalSchemaValid?: boolean;
};
type Stages =
  | StreamStage
  | "http_submitted"
  | "http_headers"
  | "http_body_started"
  | "http_body_completed"
  | "response_parsed"
  | "proposal_schema_checked";
type Observe = (
  stage: Stages,
  details?: StreamObservation,
  observedAt?: number,
) => void;

class ResponsesStream {
  private sequence = -1;
  private responseId?: string;
  private intermediateModel?: string;
  private inconsistentMetadata = false;
  private readonly items = new Map<number, Item>();
  private location?: Location;
  private deltas = "";
  private doneText?: string;
  private refused = false;
  private endMarker = false;
  terminal?: Terminal;

  constructor(private readonly observe: Observe) {}

  private associateText(location: Location) {
    if (this.location && !sameLocation(this.location, location))
      reject("stream_inconsistent_output");
    const item = this.items.get(location.output_index);
    if (item && (item.type !== "message" || item.id !== location.item_id))
      reject("stream_inconsistent_output");
    this.location = location;
  }

  private intermediate(event: Event) {
    const response = read(responseSchema, event.response);
    if (this.responseId !== undefined && this.responseId !== response.id)
      this.inconsistentMetadata = true;
    this.responseId ??= response.id;
    if (response.model !== undefined) {
      if (
        typeof response.model !== "string" ||
        (this.intermediateModel !== undefined &&
          this.intermediateModel !== response.model)
      ) {
        this.inconsistentMetadata = true;
      } else {
        this.intermediateModel ??= response.model;
      }
    }
  }

  private setTerminal(
    status: "completed" | "incomplete" | "failed",
    payload: unknown,
    observedAt: number,
  ) {
    const response = read(responseSchema, payload);
    if (response.status !== status) reject("stream_event");
    if (
      Buffer.byteLength(JSON.stringify(payload)) >
      streamingLimits.finalResponseBytes
    )
      reject("stream_limit");
    this.terminal = { status, payload };
    this.inconsistentMetadata ||=
      (this.responseId !== undefined && this.responseId !== response.id) ||
      (this.intermediateModel !== undefined &&
        this.intermediateModel !== response.model);
    this.observe(
      "terminal_response",
      { providerStatus: status, providerCompleted: status === "completed" },
      observedAt,
    );
    this.observe("response_parsed");
  }

  receive(name: string, data: string) {
    if (this.endMarker) reject("stream_after_terminal");
    if (data === "[DONE]") {
      if (!this.terminal || (name && name !== "message"))
        reject("stream_framing");
      this.endMarker = true;
      return;
    }
    // Transport framing may finish after a terminal response. Application
    // events, including additive types, may only precede that boundary.
    if (this.terminal) reject("stream_after_terminal");
    const observedAt = performance.now();
    const event = readEvent(name, data);
    if (event.sequence_number <= this.sequence) reject("stream_event");
    this.sequence = event.sequence_number;

    switch (event.type) {
      case "response.created":
      case "response.in_progress":
        this.intermediate(event);
        break;
      case "response.output_item.added":
      case "response.output_item.done": {
        const { output_index, item } = read(itemEventSchema, event);
        const existing = this.items.get(output_index);
        if (
          existing &&
          (existing.id !== item.id || existing.type !== item.type)
        )
          reject("stream_inconsistent_output");
        this.items.set(output_index, item);
        if (this.location?.output_index === output_index)
          this.associateText(this.location);
        break;
      }
      case "response.output_text.delta": {
        if (this.doneText !== undefined) reject("stream_inconsistent_output");
        const delta = read(deltaSchema, event);
        this.associateText(delta);
        if (delta.delta && !this.deltas) this.observe("first_output_text");
        this.deltas += delta.delta;
        if (Buffer.byteLength(this.deltas) > maxDiscoveryProposalBytes)
          reject("stream_limit");
        break;
      }
      case "response.output_text.done": {
        const done = read(textDoneSchema, event);
        this.associateText(done);
        if (Buffer.byteLength(done.text) > maxDiscoveryProposalBytes)
          reject("stream_limit");
        if (
          this.doneText !== undefined ||
          (this.deltas && this.deltas !== done.text)
        )
          reject("stream_inconsistent_output");
        this.doneText = done.text;
        this.deltas = "";
        this.observe("output_text_done");
        break;
      }
      case "response.refusal.delta":
      case "response.refusal.done":
        read(locationSchema, event);
        this.refused = true;
        break;
      case "response.completed":
      case "response.failed":
      case "response.incomplete": {
        const status =
          event.type === "response.completed"
            ? "completed"
            : event.type === "response.failed"
              ? "failed"
              : "incomplete";
        this.setTerminal(status, event.response, observedAt);
        break;
      }
      case "error":
        this.terminal = { status: "error" };
        this.observe(
          "terminal_response",
          { providerStatus: "error" },
          observedAt,
        );
        break;
      default:
        // Additive provider events have no authority over text or completion.
        break;
    }
  }

  validateOutput(payload: unknown, text: string) {
    if (this.inconsistentMetadata) reject("stream_inconsistent_output");
    if (Buffer.byteLength(text) > maxDiscoveryProposalBytes)
      reject("stream_limit");
    const observed = this.doneText ?? (this.deltas || undefined);
    if (observed !== undefined && observed !== text)
      reject("stream_inconsistent_output");
    // The shared envelope has already checked the output items and text shape.
    const output = z.object({ output: z.array(itemSchema) }).safeParse(payload)
      .data?.output;
    if (!output) reject("stream_inconsistent_output");
    for (const [index, item] of this.items) {
      if (output[index]?.id !== item.id || output[index]?.type !== item.type)
        reject("stream_inconsistent_output");
    }
    if (this.location) {
      const { item_id, output_index, content_index } = this.location;
      if (
        output[output_index]?.id !== item_id ||
        output[output_index]?.type !== "message" ||
        content_index !== 0
      )
        reject("stream_inconsistent_output");
    }
  }

  get hasRefusal() {
    return this.refused;
  }
}

export async function observeDiscoveryStream(options: {
  apiKey: string;
  profile: ReturnType<typeof resolveOpenAiProfile>;
  body: string;
  signal: AbortSignal;
  transport: typeof fetch;
  isActive: () => boolean;
  submission: { at: number | null };
  observe: Observe;
  rememberPricing?: OpenAiPricingObserver;
  rememberAccounting: (
    accounting: Accounting["accounting"],
    usage: DiscoveryUsage | undefined,
  ) => void;
}) {
  const { signal, isActive, submission, transport } = options;
  const observe: Observe = (...args) => {
    try {
      options.observe(...args);
    } catch {
      // Supplementary diagnostics cannot settle or re-enter the transport.
    }
  };
  const failure = (
    category:
      | "invalid_output"
      | "provider_unavailable"
      | "rate_limit"
      | "cancelled",
    diagnostic?:
      | StreamFailure
      | "invalid_envelope"
      | "invalid_proposal"
      | "provider_rejection"
      | "rate_limit"
      | "transport_failure",
  ) => ({ ok: false as const, category, diagnostic });
  const request: RequestInit = {
    method: "POST",
    headers: {
      authorization: "Bearer " + options.apiKey,
      "content-type": "application/json",
      accept: "text/event-stream",
    },
    redirect: "error",
    signal,
    body: options.body,
  };
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let closed = false;
  const cancel = () => void reader?.cancel().catch(() => undefined);
  try {
    let pending: ReturnType<typeof transport>;
    const submittedAt = performance.now();
    if (!isActive()) return failure("cancelled");
    try {
      pending = transport("https://api.openai.com/v1/responses", request);
    } finally {
      // A synchronous exception still follows actual local transport entry.
      submission.at = submittedAt;
      observe("http_submitted", undefined, submittedAt);
    }
    const response = await pending;
    if (!isActive()) {
      void response.body?.cancel().catch(() => undefined);
      return failure("cancelled");
    }
    observe("http_headers", { httpStatus: response.status });
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      return response.status === 429
        ? failure("rate_limit", "rate_limit")
        : failure("provider_unavailable", "provider_rejection");
    }
    const contentType = response.headers
      .get("content-type")
      ?.split(";")[0]
      ?.trim()
      .toLowerCase();
    if (!response.body || contentType !== "text/event-stream") {
      void response.body?.cancel().catch(() => undefined);
      return failure("invalid_output", "stream_framing");
    }
    reader = response.body.getReader();
    signal.addEventListener("abort", cancel, { once: true });
    const stream = new ResponsesStream(observe);
    const framing = new DiagnosticSse();
    let metadata: Accounting | undefined;
    let receivedBytes = false;
    let receivedFrame = false;
    while (isActive()) {
      const chunk = await reader.read();
      if (!isActive()) return failure("cancelled");
      if (chunk.done) {
        closed = true;
        observe("http_body_completed");
        framing.finish();
        break;
      }
      if (chunk.value.byteLength && !receivedBytes) {
        receivedBytes = true;
        observe("http_body_started");
      }
      for (const frame of framing.push(chunk.value)) {
        if (!isActive()) return failure("cancelled");
        if (!receivedFrame) {
          receivedFrame = true;
          observe("first_sse_event");
        }
        stream.receive(frame.name, frame.data);
        if (stream.terminal?.status === "error")
          return failure("provider_unavailable", "stream_provider_error");
        if (stream.terminal && !metadata) {
          if (!isActive()) return failure("cancelled");
          metadata = readOpenAiResponseAccounting(
            stream.terminal.payload,
            options.profile,
            discoveryContextLimits.outputTokens,
            options.rememberPricing,
          );
          if (!isActive()) return failure("cancelled");
          options.rememberAccounting(metadata.accounting, metadata.usage);
          observe("provider_metadata_checked");
        }
      }
    }
    if (!isActive()) return failure("cancelled");
    const terminal = stream.terminal;
    if (!terminal || !metadata)
      return failure(
        "invalid_output",
        stream.hasRefusal ? "stream_refusal" : "stream_missing_terminal",
      );
    if (terminal.status === "failed")
      return failure("provider_unavailable", "stream_failed");
    if (terminal.status === "incomplete")
      return failure("invalid_output", "stream_incomplete");
    if (stream.hasRefusal) return failure("invalid_output", "stream_refusal");
    if (terminal.status !== "completed" || !metadata.acceptsMetadata)
      return failure("invalid_output", "invalid_envelope");
    observe("proposal_validation_started");
    const content = readDiscoveryProposalText(
      terminal.payload,
      options.profile,
    );
    if (content === undefined)
      return failure("invalid_output", "invalid_envelope");
    stream.validateOutput(terminal.payload, content);
    if (!isActive()) return failure("cancelled");
    const proposal = parseDiscoveryProposal(content, (valid) => {
      if (isActive())
        observe("proposal_schema_checked", { proposalSchemaValid: valid });
    });
    if (!isActive()) return failure("cancelled");
    return proposal
      ? { ok: true as const, value: proposal }
      : failure("invalid_output", "invalid_proposal");
  } catch (error) {
    if (!isActive()) return failure("cancelled");
    if (
      error instanceof StreamFramingError ||
      error instanceof DiagnosticStreamError
    )
      return failure("invalid_output", error.category);
    return failure("provider_unavailable", "transport_failure");
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!closed && !signal.aborted) cancel();
    reader?.releaseLock();
  }
}
