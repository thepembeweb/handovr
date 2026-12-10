import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import {
  discoveryModelProfileIdSchema,
  estimateOpenAiMicroUsd,
  legacyDiscoveryProfile,
  lunaDiscoveryProfile,
  openAiResponseAccountingSchema,
  resolveOpenAiProfile,
} from "@handovr/contracts";
import {
  createDiscoveryModelDeadline,
  discoveryAbort,
  discoveryContextLimits,
  discoveryDiagnosticSchema,
  discoveryFailureSchema,
  discoveryModelStageSchema,
  discoveryPromptVersion,
  type AnalysisContext,
} from "@handovr/discovery/runtime";
import { z } from "zod";
import { streamingLimits } from "./diagnostic-sse.js";
import {
  discoveryStreamingRequestBody,
  observeDiscoveryStream,
  streamFailureSchema,
  streamProviderStatusSchema,
  streamStageSchema,
} from "./diagnostic-stream.js";
import { discoveryRequestBody, openAiDiscoveryModel } from "./model-adapter.js";

export const diagnosticDeadlineMs = 20_000;
export const diagnosticScenario = "complete-process";
const observationModeSchema = z.enum(["non_streaming", "streaming"]);
type ObservationMode = z.infer<typeof observationModeSchema>;

function diagnosticCostPlan(
  profile: ReturnType<typeof resolveOpenAiProfile>,
  observationMode: ObservationMode,
) {
  const inputTokenAllowance = 10_000;
  const cacheWriteSurcharge =
    observationMode === "streaming"
      ? inputTokenAllowance *
        profile.model.pricing.uncachedInputPerMillion *
        0.25
      : 0;
  const estimatedMicroUsd = estimateOpenAiMicroUsd(
    profile.modelId,
    inputTokenAllowance,
    discoveryContextLimits.outputTokens,
  );
  return {
    reserveUsd: profile.acceptance === "legacy" ? 0.008 : 0.003,
    estimatedMaximumUsd: (estimatedMicroUsd + cacheWriteSurcharge) / 1_000_000,
    inputTokenAllowance,
    cachedInputAssumption: 0,
    rates: profile.model.pricing,
    basis:
      observationMode === "streaming"
        ? "Standard short-context rates, padded input and a 25% surcharge for 30-minute cache writes. Verify tier, rates and usage before execution."
        : "Standard short-context rates and padded input. Output ceiling includes reasoning. Verify tokenizer, rates and usage before execution.",
  };
}

const amount = z
  .string()
  .regex(/^\d+(?:\.\d{1,8})?$/u)
  .transform(Number);
const stageSchema = discoveryModelStageSchema.or(streamStageSchema);
const failureSchema = discoveryDiagnosticSchema.or(streamFailureSchema);
const observationSchema = z
  .object({
    event: stageSchema.or(z.literal("model_diagnostic")),
    elapsedMs: z.number().finite().nonnegative(),
    diagnostic: failureSchema.optional(),
    httpStatus: z.number().int().min(100).max(599).optional(),
    providerCompleted: z.boolean().optional(),
    providerStatus: streamProviderStatusSchema.optional(),
    proposalSchemaValid: z.boolean().optional(),
  })
  .strict()
  .refine(
    ({ event, elapsedMs }) =>
      event === "diagnostic_completed" || elapsedMs <= diagnosticDeadlineMs,
  );

const elapsed = z.number().nonnegative().finite();
const tokenCount = z.number().int().nonnegative().max(1_050_000);
const withinOneRequest = z.union([z.literal(0), z.literal(1)]);
const diagnosticFailure = failureSchema.or(
  z.enum(["external_cancellation", "preparation_failure"]),
);
export const discoveryDiagnosticMeasurementsSchema = z
  .object({
    mode: z.enum(["authorized_live_provider", "scripted_transport"]),
    requestBytes: z
      .number()
      .int()
      .nonnegative()
      .max(128 * 1024)
      .nullable(),
    adapterEntries: withinOneRequest,
    elapsedMs: elapsed,
    lastStage: stageSchema.nullable(),
    httpStatus: z.number().int().min(100).max(599).nullable(),
    outcome: discoveryFailureSchema.or(
      z.enum(["ok", "transport_failure", "preparation_failure", "cancelled"]),
    ),
    diagnostic: diagnosticFailure.nullable(),
    responseValidity: z.enum([
      "valid",
      "invalid_proposal",
      "invalid_envelope",
      "unknown",
    ]),
    transportEntered: z.boolean(),
    transportSubmissions: withinOneRequest,
    responseConfirmed: z.boolean(),
    responseCompleted: z.boolean(),
    providerCompleted: z.boolean().nullable(),
    proposalSchemaValid: z.boolean().nullable(),
    responseAccounting: openAiResponseAccountingSchema.nullable(),
    streaming: z
      .object({
        providerStatus: streamProviderStatusSchema.nullable(),
        outputTextCompleted: z.literal(true).nullable(),
        streamClosed: z.literal(true).nullable(),
        durationsMs: z
          .object({
            submissionToFirstText: elapsed.nullable(),
            headersToFirstText: elapsed.nullable(),
            firstToFinalText: elapsed.nullable(),
            firstTextToTerminalResponse: elapsed.nullable(),
            finalTextToTerminalResponse: elapsed.nullable(),
            terminalResponseToStreamClosure: elapsed.nullable(),
            metadataValidation: elapsed.nullable(),
            finalValidation: elapsed.nullable(),
          })
          .strict(),
      })
      .strict()
      .optional(),
    durationsMs: z.object({
      submissionToHeaders: elapsed.nullable(),
      bodyTransfer: elapsed.nullable(),
      parsing: elapsed.nullable(),
      structuredValidation: elapsed.nullable(),
    }),
    usage: z.discriminatedUnion("state", [
      z
        .object({
          state: z.literal("known"),
          inputTokens: tokenCount,
          outputTokens: tokenCount.max(discoveryContextLimits.outputTokens),
          cachedInputTokens: tokenCount.optional(),
          reasoningTokens: tokenCount
            .max(discoveryContextLimits.outputTokens)
            .optional(),
          estimatedMicroUsd: z.number().finite().nonnegative().optional(),
        })
        .strict(),
      z.object({ state: z.literal("unknown") }).strict(),
      z.object({ state: z.literal("invalid") }).strict(),
    ]),
    observations: z.array(observationSchema).max(streamingLimits.observations),
  })
  .strict();

const diagnosticOptions = {
  "dry-run": { type: "boolean" },
  profile: { type: "string" },
  stream: { type: "boolean" },
  "execute-live": { type: "boolean" },
  "confirm-owner-approval": { type: "boolean" },
  "confirm-usage-reconciled": { type: "boolean" },
  "remaining-usd": { type: "string" },
  "verified-estimate-usd": { type: "string" },
} as const;

function diagnosticArguments(args: string[]) {
  try {
    const { tokens, values } = parseArgs({
      args,
      options: diagnosticOptions,
      tokens: true,
    });
    const names = tokens.flatMap((token) =>
      token.kind === "option" ? [token.name] : [],
    );
    if (new Set(names).size !== names.length)
      throw new Error("Repeated option.");
    return values;
  } catch {
    throw new Error("Unrecognized diagnostic arguments.");
  }
}

type DiscoveryProfile = z.infer<typeof discoveryModelProfileIdSchema>;

export function selectDiscoveryDiagnostic(args: string[]) {
  const values = diagnosticArguments(args);
  const checked = discoveryModelProfileIdSchema.safeParse(
    values.profile ?? legacyDiscoveryProfile,
  );
  if (!checked.success)
    throw new Error("Unknown or incompatible discovery profile.");
  const profile = checked.data;
  const observationMode = values.stream ? "streaming" : "non_streaming";
  if (observationMode === "streaming" && profile !== lunaDiscoveryProfile)
    throw new Error("Streaming requires the explicit Luna discovery profile.");
  const requestedPreflight =
    values["confirm-owner-approval"] ||
    values["confirm-usage-reconciled"] ||
    values["remaining-usd"] !== undefined ||
    values["verified-estimate-usd"] !== undefined;
  if (!values["execute-live"] && !requestedPreflight)
    return { mode: "offline_dry_run", profile, observationMode } as const;
  const plan = diagnosticCostPlan(
    resolveOpenAiProfile("discovery", profile),
    observationMode,
  );
  const verifiedAmounts = z
    .object({
      remainingUsd: amount.pipe(z.number().min(plan.reserveUsd).max(0.25)),
      verifiedEstimateUsd: amount.pipe(
        z.number().min(plan.estimatedMaximumUsd).max(plan.reserveUsd),
      ),
    })
    .safeParse({
      remainingUsd: values["remaining-usd"],
      verifiedEstimateUsd: values["verified-estimate-usd"],
    });
  if (
    values["dry-run"] ||
    !values["execute-live"] ||
    values.profile === undefined ||
    !values["confirm-owner-approval"] ||
    !values["confirm-usage-reconciled"] ||
    !verifiedAmounts.success
  )
    throw new Error(
      "Live admission requires explicit mode and profile, owner approval, reconciled usage and verified cost and allowance.",
    );
  return {
    mode: "authorized_live_provider",
    profile,
    observationMode,
  } as const;
}

export function selectDiscoveryDiagnosticMode(args: string[]) {
  return selectDiscoveryDiagnostic(args).mode;
}

const sourceShaSchema = z.string().regex(/^[0-9a-f]{40}$/u);
export function discoveryDiagnosticIdentity(
  sourceSha?: string,
  profileId: DiscoveryProfile = legacyDiscoveryProfile,
  observationMode: ObservationMode = "non_streaming",
) {
  const profile = resolveOpenAiProfile("discovery", profileId);
  return {
    runId: randomUUID(),
    observationMode,
    sourceSha: sourceShaSchema.safeParse(sourceSha).data ?? null,
    model: profile.modelId,
    requestedModelId: profile.modelId,
    modelSnapshot: profile.model.snapshot,
    modelProfileId: profile.id,
    requestedProfileId: profile.id,
    modelProfileVersion: profile.version,
    promptVersion: discoveryPromptVersion,
    scenario: diagnosticScenario,
    deadlineMs: diagnosticDeadlineMs,
    maximumRequests: 1,
    retryCount: 0,
    outputTokenLimit: discoveryContextLimits.outputTokens,
    requestConfiguration: {
      store: false,
      strict: true,
      tools: 0,
      reasoningEffort: profile.reasoningEffort ?? null,
    },
    costPlan: diagnosticCostPlan(profile, observationMode),
  };
}

export async function runDiscoveryDiagnostic(options: {
  apiKey: string;
  signal: AbortSignal;
  prepare: () => AnalysisContext | Promise<AnalysisContext>;
  sourceSha?: string;
  profile?: DiscoveryProfile;
  liveArguments?: string[];
  observationMode?: ObservationMode;
  transport?: typeof fetch | undefined;
}) {
  const startedAt = performance.now();
  const profile = options.profile ?? legacyDiscoveryProfile;
  const observationMode = observationModeSchema.parse(
    options.observationMode ?? "non_streaming",
  );
  const streaming = observationMode === "streaming";
  if (streaming && profile !== lunaDiscoveryProfile)
    throw new Error("Streaming requires the Luna discovery profile.");
  const identity = discoveryDiagnosticIdentity(
    options.sourceSha,
    profile,
    observationMode,
  );
  if (options.transport === undefined) {
    const selection = selectDiscoveryDiagnostic(options.liveArguments ?? []);
    if (
      process.env.CI ||
      process.env.GITHUB_ACTIONS ||
      selection.mode !== "authorized_live_provider" ||
      selection.profile !== profile ||
      selection.observationMode !== observationMode ||
      identity.sourceSha === null
    )
      throw new Error(
        "Live diagnostics require matching preflight outside CI and a clean exact source SHA.",
      );
    const model = resolveOpenAiProfile("discovery", profile).model;
    if (
      model.lifecycle.shutdownDate !== undefined &&
      model.lifecycle.shutdownDate <= new Date().toISOString().slice(0, 10)
    )
      throw new Error(
        "Selected diagnostic model has a known shutdown date in the past.",
      );
  }
  if (!options.apiKey.trim())
    throw new Error("An operator-provided API key is required.");
  const deadline = createDiscoveryModelDeadline(
    options.signal,
    diagnosticDeadlineMs,
    discoveryAbort.model_deadline,
    startedAt,
  );
  const mode = options.transport
    ? "scripted_transport"
    : "authorized_live_provider";
  const model = openAiDiscoveryModel(
    { apiKey: options.apiKey, profile },
    options.transport,
  );
  const observations: z.infer<typeof observationSchema>[] = [];
  let collecting = true;
  let adapterEntries = 0;
  const streamSubmission = { at: null as number | null };
  let requestBytes: number | null = null;
  let lastStage: z.infer<typeof stageSchema> | null = null;
  let httpStatus: number | null = null;
  let failure = "preparation_failure";
  let finalAccounting:
    | z.infer<typeof openAiResponseAccountingSchema>
    | undefined;
  let finalUsage: Extract<
    Awaited<ReturnType<typeof model.analyzeTurn>>,
    { ok: true }
  >["usage"];
  const record = (event: z.input<typeof observationSchema>) => {
    if (
      !collecting ||
      (deadline.signal.aborted &&
        !(streaming && event.event === "http_submitted")) ||
      observations.length >= (streaming ? streamingLimits.observations - 1 : 9)
    )
      return;
    try {
      const checked = observationSchema.safeParse(event);
      if (!checked.success) return;
      observations.push(checked.data);
      if (checked.data.event !== "model_diagnostic")
        lastStage = checked.data.event;
      if (checked.data.httpStatus !== undefined)
        httpStatus = checked.data.httpStatus;
    } catch {
      // Observation failures cannot change the result or submission count.
    }
  };
  const recordStream: Parameters<
    typeof observeDiscoveryStream
  >[0]["observe"] = (event, details, observedAt = performance.now()) => {
    record({ event, elapsedMs: observedAt - startedAt, ...details });
  };
  const execute = async () => {
    if (!deadline.isActive()) return;
    const context = await options.prepare();
    if (!deadline.isActive()) return;
    const request = discoveryRequestBody(context, profile);
    const body = streaming ? discoveryStreamingRequestBody(request) : request;
    requestBytes = Buffer.byteLength(body, "utf8");
    if (!deadline.isActive()) return;
    adapterEntries++;
    if (streaming) {
      record({
        event: "adapter_entered",
        elapsedMs: performance.now() - startedAt,
      });
      const result = await observeDiscoveryStream({
        apiKey: options.apiKey,
        profile: resolveOpenAiProfile("discovery", profile),
        body,
        signal: deadline.signal,
        transport: options.transport ?? fetch,
        isActive: deadline.isActive,
        submission: streamSubmission,
        observe: recordStream,
        rememberAccounting: (accounting, usage) => {
          if (!collecting || deadline.signal.aborted) return;
          finalAccounting = accounting;
          finalUsage = usage;
        },
      });
      if (!result.ok && result.diagnostic)
        record({
          event: "model_diagnostic",
          elapsedMs: performance.now() - startedAt,
          diagnostic: result.diagnostic,
        });
      return result;
    }
    return model.analyzeTurn(
      context,
      deadline.signal,
      record,
      deadline.isActive,
    );
  };
  let result: Awaited<ReturnType<typeof execute>> = undefined;
  try {
    result = await Promise.race([execute(), deadline.interrupted]);
  } catch {
    // Preparation errors and provider faults never return raw exception text.
    failure = adapterEntries ? "transport_failure" : "preparation_failure";
  } finally {
    collecting = false;
    deadline.isActive();
    deadline.close();
  }
  const timedOut = deadline.timedOut();
  const cancelled = options.signal.aborted && !timedOut;
  const outcome = timedOut
    ? "timeout"
    : cancelled
      ? "cancelled"
      : result?.ok
        ? "ok"
        : (result?.category ?? failure);
  const reported = observations.find(
    ({ event }) => event === "model_diagnostic",
  )?.diagnostic;
  const responseValidity =
    result?.ok && outcome === "ok"
      ? "valid"
      : reported === "invalid_proposal" || reported === "invalid_envelope"
        ? reported
        : "unknown";
  const duration = (from: string, to: string) => {
    const start =
      streaming && from === "http_submitted" && streamSubmission.at !== null
        ? streamSubmission.at - startedAt
        : observations.find(({ event }) => event === from)?.elapsedMs;
    const end = observations.find(({ event }) => event === to)?.elapsedMs;
    return start === undefined || end === undefined ? null : end - start;
  };
  const transportSubmissions = streaming
    ? Number(streamSubmission.at !== null)
    : observations.filter(({ event }) => event === "http_submitted").length;
  const observation = (event: z.infer<typeof stageSchema>) =>
    observations.find((item) => item.event === event);
  if (result && "accounting" in result) finalAccounting = result.accounting;
  if (result && "usage" in result) finalUsage = result.usage;
  const elapsedMs = performance.now() - startedAt;
  if (streaming)
    observations.push({ event: "diagnostic_completed", elapsedMs });
  const measurements = discoveryDiagnosticMeasurementsSchema.parse({
    mode,
    requestBytes,
    adapterEntries,
    elapsedMs,
    lastStage,
    httpStatus,
    outcome,
    diagnostic: timedOut
      ? observations.some(({ event }) => event === "http_headers") &&
        !observations.some(({ event }) => event === "http_body_completed") &&
        httpStatus !== null &&
        httpStatus >= 200 &&
        httpStatus < 300
        ? "body_deadline"
        : "model_deadline"
      : cancelled
        ? "external_cancellation"
        : (reported ?? (result ? null : failure)),
    responseValidity,
    transportEntered: transportSubmissions > 0,
    transportSubmissions,
    responseConfirmed: httpStatus !== null,
    responseCompleted: observations.some(
      ({ event }) => event === "http_body_completed",
    ),
    providerCompleted:
      observation("terminal_response")?.providerCompleted ??
      observation("response_parsed")?.providerCompleted ??
      null,
    proposalSchemaValid:
      reported === "invalid_proposal"
        ? false
        : streaming
          ? (observation("proposal_schema_checked")?.proposalSchemaValid ??
            null)
          : result?.ok && outcome === "ok"
            ? true
            : null,
    responseAccounting: finalAccounting ?? null,
    ...(streaming && {
      streaming: {
        providerStatus:
          observation("terminal_response")?.providerStatus ?? null,
        outputTextCompleted: observation("output_text_done") ? true : null,
        streamClosed: observation("http_body_completed") ? true : null,
        durationsMs: {
          submissionToFirstText: duration(
            "http_submitted",
            "first_output_text",
          ),
          headersToFirstText: duration("http_headers", "first_output_text"),
          firstToFinalText: duration("first_output_text", "output_text_done"),
          firstTextToTerminalResponse: duration(
            "first_output_text",
            "terminal_response",
          ),
          finalTextToTerminalResponse: duration(
            "output_text_done",
            "terminal_response",
          ),
          terminalResponseToStreamClosure: duration(
            "terminal_response",
            "http_body_completed",
          ),
          metadataValidation: duration(
            "response_parsed",
            "provider_metadata_checked",
          ),
          finalValidation: duration(
            "proposal_validation_started",
            "proposal_schema_checked",
          ),
        },
      },
    }),
    durationsMs: {
      submissionToHeaders: duration("http_submitted", "http_headers"),
      bodyTransfer: duration("http_headers", "http_body_completed"),
      parsing: streaming
        ? duration("terminal_response", "response_parsed")
        : duration("http_body_completed", "response_parsed"),
      structuredValidation: duration(
        streaming ? "proposal_validation_started" : "response_parsed",
        "proposal_schema_checked",
      ),
    },
    usage: finalUsage
      ? { state: "known" as const, ...finalUsage }
      : {
          state:
            finalAccounting?.usageReceipt === "invalid" ? "invalid" : "unknown",
        },
    observations,
  });
  return { ...identity, ...measurements };
}
