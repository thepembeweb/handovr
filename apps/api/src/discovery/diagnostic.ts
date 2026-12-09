import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import {
  discoveryModelProfileIdSchema,
  estimateOpenAiMicroUsd,
  legacyDiscoveryProfile,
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
import { discoveryRequestBody, openAiDiscoveryModel } from "./model-adapter.js";

export const diagnosticDeadlineMs = 20_000;
export const diagnosticScenario = "complete-process";
function diagnosticCostPlan(profile: ReturnType<typeof resolveOpenAiProfile>) {
  const inputTokenAllowance = 10_000;
  return {
    reserveUsd: profile.acceptance === "legacy" ? 0.008 : 0.003,
    estimatedMaximumUsd:
      estimateOpenAiMicroUsd(
        profile.modelId,
        inputTokenAllowance,
        discoveryContextLimits.outputTokens,
      ) / 1_000_000,
    inputTokenAllowance,
    cachedInputAssumption: 0,
    rates: profile.model.pricing,
    basis:
      "Standard short-context rates and padded input. Output ceiling includes reasoning. Verify tokenizer, rates and usage before execution.",
  };
}

const amount = z
  .string()
  .regex(/^\d+(?:\.\d{1,8})?$/u)
  .transform(Number);
const observationSchema = z
  .object({
    event: discoveryModelStageSchema.or(z.literal("model_diagnostic")),
    elapsedMs: z.number().finite().nonnegative().max(diagnosticDeadlineMs),
    diagnostic: discoveryDiagnosticSchema.optional(),
    httpStatus: z.number().int().min(100).max(599).optional(),
    providerCompleted: z.boolean().optional(),
  })
  .strict();

const elapsed = z.number().nonnegative().finite();
const tokenCount = z.number().int().nonnegative().max(1_050_000);
const withinOneRequest = z.union([z.literal(0), z.literal(1)]);
const diagnosticFailure = discoveryDiagnosticSchema.or(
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
    lastStage: discoveryModelStageSchema.nullable(),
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
    observations: z.array(observationSchema).max(9),
  })
  .strict();

const diagnosticOptions = {
  "dry-run": { type: "boolean" },
  profile: { type: "string" },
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

type DiscoveryProfile = z.infer<typeof discoveryModelProfileIdSchema>;

export function selectDiscoveryDiagnostic(args: string[]) {
  const values = diagnosticArguments(args);
  const checked = discoveryModelProfileIdSchema.safeParse(
    values.profile ?? legacyDiscoveryProfile,
  );
  if (!checked.success)
    throw new Error("Unknown or incompatible discovery profile.");
  const profile = checked.data;
  const requestedPreflight =
    values["confirm-owner-approval"] ||
    values["confirm-usage-reconciled"] ||
    values["remaining-usd"] !== undefined ||
    values["verified-estimate-usd"] !== undefined;
  if (!values["execute-live"] && !requestedPreflight)
    return { mode: "offline_dry_run", profile } as const;
  const plan = diagnosticCostPlan(resolveOpenAiProfile("discovery", profile));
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
  return { mode: "authorized_live_provider", profile } as const;
}

export function selectDiscoveryDiagnosticMode(args: string[]) {
  return selectDiscoveryDiagnostic(args).mode;
}

const sourceShaSchema = z.string().regex(/^[0-9a-f]{40}$/u);
export function discoveryDiagnosticIdentity(
  sourceSha?: string,
  profileId: DiscoveryProfile = legacyDiscoveryProfile,
) {
  const profile = resolveOpenAiProfile("discovery", profileId);
  return {
    runId: randomUUID(),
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
    costPlan: diagnosticCostPlan(profile),
  };
}

export async function runDiscoveryDiagnostic(options: {
  apiKey: string;
  signal: AbortSignal;
  prepare: () => AnalysisContext | Promise<AnalysisContext>;
  sourceSha?: string;
  profile?: DiscoveryProfile;
  liveArguments?: string[];
  transport?: typeof fetch;
}) {
  const startedAt = performance.now();
  const profile = options.profile ?? legacyDiscoveryProfile;
  const identity = discoveryDiagnosticIdentity(options.sourceSha, profile);
  if (options.transport === undefined) {
    const selection = selectDiscoveryDiagnostic(options.liveArguments ?? []);
    if (
      process.env.CI ||
      process.env.GITHUB_ACTIONS ||
      selection.mode !== "authorized_live_provider" ||
      selection.profile !== profile ||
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
  let requestBytes: number | null = null;
  let lastStage: z.infer<typeof discoveryModelStageSchema> | null = null;
  let httpStatus: number | null = null;
  let failure = "preparation_failure";
  const execute = async () => {
    if (!deadline.isActive()) return;
    const context = await options.prepare();
    if (!deadline.isActive()) return;
    requestBytes = Buffer.byteLength(
      discoveryRequestBody(context, profile),
      "utf8",
    );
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
  const duration = (from: string, to: string) => {
    const start = observations.find(({ event }) => event === from)?.elapsedMs;
    const end = observations.find(({ event }) => event === to)?.elapsedMs;
    return start === undefined || end === undefined ? null : end - start;
  };
  const transportSubmissions = observations.filter(
    ({ event }) => event === "http_submitted",
  ).length;
  const measurements = discoveryDiagnosticMeasurementsSchema.parse({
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
    transportEntered: transportSubmissions > 0,
    transportSubmissions,
    responseConfirmed: httpStatus !== null,
    responseCompleted: observations.some(
      ({ event }) => event === "http_body_completed",
    ),
    providerCompleted:
      observations.find(({ event }) => event === "response_parsed")
        ?.providerCompleted ?? null,
    proposalSchemaValid:
      reported === "invalid_proposal"
        ? false
        : result?.ok && outcome === "ok"
          ? true
          : null,
    responseAccounting: result?.accounting ?? null,
    durationsMs: {
      submissionToHeaders: duration("http_submitted", "http_headers"),
      bodyTransfer: duration("http_headers", "http_body_completed"),
      parsing: duration("http_body_completed", "response_parsed"),
      structuredValidation: duration(
        "response_parsed",
        "proposal_schema_checked",
      ),
    },
    usage: result?.usage
      ? { state: "known" as const, ...result.usage }
      : {
          state:
            result?.accounting?.usageReceipt === "invalid"
              ? "invalid"
              : "unknown",
        },
    observations,
  });
  return { ...identity, ...measurements };
}
