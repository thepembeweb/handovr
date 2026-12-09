import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import {
  createDiscoveryModelDeadline,
  discoveryAbort,
  discoveryContextLimits,
  discoveryDiagnosticSchema,
  discoveryModelStageSchema,
  discoveryPromptVersion,
  type AnalysisContext,
} from "@handovr/discovery/runtime";
import { z } from "zod";
import {
  discoveryRequestBody,
  openAiDiscoveryModel,
  supportedDiscoveryModel,
} from "./model-adapter.js";

export const diagnosticDeadlineMs = 20_000;
export const diagnosticReserveUsd = 0.008;
export const diagnosticScenario = "complete-process";
export const diagnosticCostPlan = {
  reserveUsd: diagnosticReserveUsd,
  estimatedMaximumUsd: 0.00752,
  inputTokenAllowance: 10_000,
  inputUsdPerMillion: 0.4,
  outputUsdPerMillion: 1.6,
  basis:
    "Planning estimate using uncached list rates and padded input tokens. Verify current rates, usage and token allowance before execution.",
} as const;

const amount = z
  .string()
  .regex(/^\d+(?:\.\d{1,8})?$/u)
  .transform(Number);
const preflightSchema = z.object({
  remainingUsd: amount.pipe(z.number().min(diagnosticReserveUsd).max(0.25)),
  verifiedEstimateUsd: amount.pipe(
    z.number().positive().max(diagnosticReserveUsd),
  ),
});
const observationSchema = z
  .object({
    event: discoveryModelStageSchema.or(z.literal("model_diagnostic")),
    elapsedMs: z.number().finite().nonnegative().max(diagnosticDeadlineMs),
    diagnostic: discoveryDiagnosticSchema.optional(),
    httpStatus: z.number().int().min(100).max(599).optional(),
  })
  .strict();

const diagnosticOptions = {
  "dry-run": { type: "boolean" },
  "execute-live": { type: "boolean" },
  "confirm-owner-approval": { type: "boolean" },
  "confirm-usage-reconciled": { type: "boolean" },
  "remaining-usd": { type: "string" },
  "verified-estimate-usd": { type: "string" },
} as const;

function diagnosticArguments(args: string[]) {
  try {
    return parseArgs({ args, options: diagnosticOptions }).values;
  } catch {
    throw new Error("Unrecognized diagnostic arguments.");
  }
}

export function selectDiscoveryDiagnosticMode(args: string[]) {
  const values = diagnosticArguments(args);
  const requestedPreflight =
    values["confirm-owner-approval"] ||
    values["confirm-usage-reconciled"] ||
    values["remaining-usd"] !== undefined ||
    values["verified-estimate-usd"] !== undefined;
  if (!values["execute-live"] && !requestedPreflight) return "offline_dry_run";
  const verifiedAmounts = preflightSchema.safeParse({
    remainingUsd: values["remaining-usd"],
    verifiedEstimateUsd: values["verified-estimate-usd"],
  });
  if (
    values["dry-run"] ||
    !values["execute-live"] ||
    !values["confirm-owner-approval"] ||
    !values["confirm-usage-reconciled"] ||
    !verifiedAmounts.success
  )
    throw new Error(
      "Live admission requires explicit selection, owner approval, reconciled usage and verified cost and allowance.",
    );
  return "authorized_live_provider";
}

const sourceShaSchema = z.string().regex(/^[0-9a-f]{40}$/u);
export function discoveryDiagnosticIdentity(sourceSha?: string) {
  return {
    runId: randomUUID(),
    sourceSha: sourceShaSchema.safeParse(sourceSha).data ?? null,
    model: supportedDiscoveryModel,
    promptVersion: discoveryPromptVersion,
    scenario: diagnosticScenario,
    deadlineMs: diagnosticDeadlineMs,
    maximumRequests: 1,
    retryCount: 0,
    outputTokenLimit: discoveryContextLimits.outputTokens,
    costPlan: diagnosticCostPlan,
  };
}

export async function runDiscoveryDiagnostic(options: {
  apiKey: string;
  signal: AbortSignal;
  prepare: () => AnalysisContext | Promise<AnalysisContext>;
  sourceSha?: string;
  transport?: typeof fetch;
}) {
  const startedAt = performance.now();
  if (!options.apiKey.trim())
    throw new Error("An operator-provided API key is required.");
  const deadline = createDiscoveryModelDeadline(
    options.signal,
    diagnosticDeadlineMs,
    discoveryAbort.model_deadline,
    startedAt,
  );
  const identity = discoveryDiagnosticIdentity(options.sourceSha);
  const mode = options.transport
    ? "scripted_transport"
    : "authorized_live_provider";
  const model = openAiDiscoveryModel(
    { apiKey: options.apiKey },
    options.transport,
  );
  const observations: z.infer<typeof observationSchema>[] = [];
  let collecting = true;
  let adapterEntries = 0;
  let requestBytes: number | null = null;
  let lastStage: z.infer<typeof discoveryModelStageSchema> | null = null;
  let httpStatus: number | null = null;
  let failure = "preparation_failure";
  const execute = async () => {
    if (!deadline.isActive()) return;
    const context = await options.prepare();
    if (!deadline.isActive()) return;
    requestBytes = Buffer.byteLength(discoveryRequestBody(context), "utf8");
    if (!deadline.isActive()) return;
    adapterEntries++;
    return model.analyzeTurn(
      context,
      deadline.signal,
      (event) => {
        if (!collecting || deadline.signal.aborted || observations.length >= 9)
          return;
        const checked = observationSchema.safeParse(event);
        if (!checked.success) return;
        observations.push(checked.data);
        if (checked.data.event !== "model_diagnostic")
          lastStage = checked.data.event;
        if (checked.data.httpStatus !== undefined)
          httpStatus = checked.data.httpStatus;
      },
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
  return {
    ...identity,
    mode,
    requestBytes,
    adapterEntries,
    elapsedMs: performance.now() - startedAt,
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
    transportEntered: observations.some(
      ({ event }) => event === "http_submitted",
    ),
    responseConfirmed: httpStatus !== null,
    responseCompleted: observations.some(
      ({ event }) => event === "http_body_completed",
    ),
    usage: result?.usage
      ? { state: "known" as const, ...result.usage }
      : { state: "unknown" as const },
    observations,
  };
}
