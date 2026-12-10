import {
  discoveryModelProfileIdSchema,
  domainIdSchema,
  openAiModelIdSchema,
  openAiResponseAccountingSchema,
} from "@handovr/contracts";
import {
  closureReasonSchema,
  discoveryFailureSchema,
  discoveryDiagnosticSchema,
  discoveryModelStageSchema,
  discoveryPromptVersion,
  questionIntentSchema,
  type DiscoveryObservation,
  type DiscoveryTurnRequest,
} from "@handovr/discovery/runtime";
import type { Pool } from "pg";
import { z } from "zod";
import { transaction } from "../voice/postgres.js";
import { databaseBudget, scopeValues, type Scope } from "./records.js";

const stageSchema = z.enum([
  ...discoveryModelStageSchema.options,
  "model_diagnostic",
  "model_aborted",
  "operation_reserved",
  "question_control_loaded",
  "invocation_admission",
  "decision_settled",
  "turn_received",
  "authority_loaded",
  "caller_control",
  "context_built",
  "model_requested",
  "model_responded",
  "proposal_checked",
  "application_issued",
  "application_rejected",
  "application_committed",
  "question_selected",
  "closure_selected",
  "turn_finished",
]);
const recoveryStateSchema = z.enum([
  "in_progress",
  "committed",
  "unresolved",
  "finished",
  "unavailable",
]);
export type RecoveryState = z.infer<typeof recoveryStateSchema>;

const kindSchema = z.enum([
  "continue",
  "clarify_intent",
  "resume_discovery",
  "close",
  "failure",
  "cancelled",
  "replay",
]);
const modelResultSchema = z.enum([
  "ok",
  "timeout",
  "invalid_output",
  "rate_limit",
  "provider_unavailable",
  "cancelled",
]);
const controlSchema = z.enum([
  "stop",
  "clarify",
  "resume",
  "unresolved",
  "model_assisted",
]);
const count = z.number().int().nonnegative().max(10000000);
const measurement = z.number().nonnegative().finite().max(100000000);
const coverage = z.number().min(0).max(100);
const optional = <T extends z.ZodType>(schema: T) =>
  schema.optional().catch(undefined);

export const observationMetadataSchema = z
  .object({
    outcome: optional(
      z.union([kindSchema, modelResultSchema, z.enum(["completed", "failed"])]),
    ),
    diagnostic: optional(discoveryDiagnosticSchema),
    lastModelStage: optional(discoveryModelStageSchema),
    httpStatus: optional(z.number().int().min(100).max(599)),
    usageKnown: optional(z.boolean()),
    recoveryState: optional(recoveryStateSchema),
    reason: optional(z.union([closureReasonSchema, discoveryFailureSchema])),
    failure: optional(discoveryFailureSchema),
    intent: optional(z.union([questionIntentSchema, controlSchema])),
    attempt: optional(z.number().int().min(1).max(3)),
    targetCategory: optional(
      z.enum([
        "gap",
        "claim",
        "contradiction",
        "dimension",
        "caller-intent",
        "resume",
        "recovery",
        "clarify",
        "opening",
      ]),
    ),
    qualification: optional(
      z.enum(["self_contained", "associated", "pending_fragment", "uncertain"]),
    ),
    disposition: optional(z.enum(["sufficient", "incomplete", "not_assessed"])),
    invocationCount: optional(count),
    omittedItems: optional(count),
    claims: optional(count),
    gaps: optional(count),
    contradictions: optional(count),
    coverageBefore: optional(coverage),
    coverageAfter: optional(coverage),
    unresolvedCriticalGaps: optional(count),
    unresolvedContradictions: optional(count),
    exhaustedObjectives: optional(count),
    promptVersion: optional(z.literal(discoveryPromptVersion)),
    modelId: optional(
      openAiModelIdSchema.or(z.enum(["scripted", "unclassified"])),
    ),
    modelProfileId: optional(discoveryModelProfileIdSchema),
    cachedInputTokens: optional(count),
    reasoningTokens: optional(count),
    ...openAiResponseAccountingSchema.partial().shape,
  })
  .strict();

export const accountingModel = (model: unknown) =>
  openAiModelIdSchema.safeParse(model).data ??
  (model === "scripted" ||
  (typeof model === "string" && model.startsWith("scripted-"))
    ? "scripted"
    : "unclassified");

const envelopeSchema = z.object({
  traceId: z.string().uuid(),
  event: stageSchema,
  elapsedMs: optional(measurement),
});

function redact(
  event: DiscoveryObservation,
  index: number,
  input: DiscoveryTurnRequest,
) {
  if (
    event.projectId !== input.projectId ||
    event.interviewId !== input.interviewId ||
    event.turnId !== input.turnId
  )
    return;
  const envelope = envelopeSchema.safeParse(event);
  if (!envelope.success) return;
  const {
    outcome,
    diagnostic,
    lastModelStage,
    httpStatus,
    usageKnown,
    reason,
    failure,
    intent,
    attempt,
    targetCategory,
    qualification,
    disposition,
    invocationCount,
    omittedItems,
    claims,
    gaps,
    contradictions,
    coverageBefore,
    coverageAfter,
    unresolvedCriticalGaps,
    unresolvedContradictions,
    exhaustedObjectives,
    promptVersion,
    modelId,
    modelProfileId,
    cachedInputTokens,
    reasoningTokens,
    returnedModelId,
    modelIdentity,
    usageReceipt,
    usageFailure,
    pricingAttribution,
  } = event;
  const metadata = observationMetadataSchema.parse({
    outcome,
    diagnostic,
    lastModelStage,
    httpStatus,
    usageKnown,
    reason,
    failure,
    intent,
    attempt,
    targetCategory,
    qualification,
    disposition,
    invocationCount,
    omittedItems,
    claims,
    gaps,
    contradictions,
    coverageBefore,
    coverageAfter,
    unresolvedCriticalGaps,
    unresolvedContradictions,
    exhaustedObjectives,
    promptVersion,
    modelId: accountingModel(modelId),
    modelProfileId,
    cachedInputTokens,
    reasoningTokens,
    returnedModelId,
    modelIdentity,
    usageReceipt,
    usageFailure,
    pricingAttribution,
  });
  return { ...envelope.data, index, metadata };
}

export async function persistDiscoveryObservations(
  pool: Pool,
  input: DiscoveryTurnRequest,
  events: readonly DiscoveryObservation[],
) {
  if (events.length > 64)
    throw new Error("Discovery trace batch exceeded its bound");
  const trace = events.flatMap((event, index) => {
    const normalized = redact(event, index, input);
    return normalized ? [normalized] : [];
  });
  if (!trace.length) return;
  const identity = [
    ...scopeValues(input),
    input.idempotencyKey,
    input.turnId,
    input.sessionId,
    input.reservationToken,
  ];
  const entered = trace.find(
    (event) =>
      event.event === "model_requested" && event.metadata.invocationCount === 1,
  );
  const responded = trace.find(
    (event) =>
      event.event === "model_responded" &&
      (entered
        ? event.traceId === entered.traceId && event.index > entered.index
        : event.metadata.invocationCount === 0),
  );
  const response = responded && events[responded.index];
  const result = modelResultSchema.safeParse(response?.outcome);
  const writes = await Promise.allSettled([
    transaction(
      pool,
      async (client) => {
        await client.query(
          `INSERT INTO handovr_m1.discovery_events
          (event_id, project_id, interview_id, turn_id, trace_id, stage, elapsed_ms, operation_key, observation_index, metadata)
          SELECT gen_random_uuid(), o.project_id, o.interview_id, o.turn_id, t."traceId", t.event, t."elapsedMs", o.operation_key, t.index, t.metadata
          FROM handovr_m1.discovery_operations o
          CROSS JOIN jsonb_to_recordset($7::jsonb) AS t("traceId" uuid, event text, "elapsedMs" double precision, index integer, metadata jsonb)
          WHERE o.project_id = $1 AND o.interview_id = $2 AND o.operation_key = $3 AND o.turn_id = $4 AND o.session_sid = $5 AND o.token = $6
          ON CONFLICT (project_id, interview_id, turn_id, trace_id, observation_index) DO NOTHING`,
          [...identity, JSON.stringify(trace)],
        );
      },
      databaseBudget(AbortSignal.timeout(300)),
    ),
    ...(entered || responded
      ? [
          transaction(
            pool,
            async (client) => {
              await client.query(
                `UPDATE handovr_m1.discovery_usage u SET
          invocation_entered_at = CASE WHEN $11::boolean
            THEN coalesce(u.invocation_entered_at, clock_timestamp()) ELSE u.invocation_entered_at END,
          finished_at = CASE WHEN $7::text IS NOT NULL THEN clock_timestamp() ELSE u.finished_at END,
          outcome = $7, input_tokens = $8, output_tokens = $9, estimated_micro_usd = $10
          FROM handovr_m1.discovery_operations o
          WHERE o.project_id = $1 AND o.interview_id = $2 AND o.operation_key = $3 AND o.turn_id = $4 AND o.session_sid = $5
            AND o.token = $6 AND u.invocation_id = o.token AND u.project_id = o.project_id
            AND u.interview_id = o.interview_id AND u.operation_key = o.operation_key AND u.finished_at IS NULL`,
                [
                  ...identity,
                  result.success ? result.data : null,
                  optional(count).parse(response?.inputTokens) ?? null,
                  optional(count).parse(response?.outputTokens) ?? null,
                  optional(measurement).parse(response?.estimatedMicroUsd) ??
                    null,
                  entered !== undefined,
                ],
              );
            },
            databaseBudget(AbortSignal.timeout(300)),
          ),
        ]
      : []),
  ]);
  if (writes.some((result) => result.status === "rejected"))
    throw new Error("Discovery diagnostics could not be confirmed");
}

export async function recordRecoveryObservation(
  pool: Pool,
  input: DiscoveryTurnRequest,
  state: RecoveryState,
) {
  const metadata = observationMetadataSchema.parse({
    recoveryState: recoveryStateSchema.parse(state),
    invocationCount: 0,
  });
  await transaction(
    pool,
    async (client) => {
      await client.query(
        `INSERT INTO handovr_m1.discovery_events
          (event_id, project_id, interview_id, turn_id, trace_id, stage, operation_key, observation_index, metadata)
        SELECT gen_random_uuid(), o.project_id, o.interview_id, o.turn_id, gen_random_uuid(), 'operation_recovery', o.operation_key, 0, $7
        FROM handovr_m1.discovery_operations o WHERE o.project_id = $1 AND o.interview_id = $2 AND o.operation_key = $3
          AND o.turn_id = $4 AND o.session_sid = $5 AND o.interview_revision = $6`,
        [
          ...scopeValues(input),
          input.idempotencyKey,
          input.turnId,
          input.sessionId,
          input.expectedInterviewRevision,
          metadata,
        ],
      );
    },
    databaseBudget(AbortSignal.timeout(300)),
  );
}

export async function readDiscoveryTrace(
  pool: Pool,
  scope: Scope,
  limit = 50,
  page: { offset?: number; requireConsent?: boolean } = {},
) {
  const offset = z
    .number()
    .int()
    .min(0)
    .max(10000)
    .parse(page.offset ?? 0);
  const bounded = z.number().int().min(1).max(100).parse(limit);
  const project = domainIdSchema.parse(scope.projectId);
  const interview = domainIdSchema.parse(scope.interviewId);
  return transaction(
    pool,
    async (client) => {
      const { rows } = await client.query<{
        turn_id: string;
        trace_id: string;
        stage: string;
        elapsed_ms: number | null;
        operation_key: string | null;
        observation_index: number | null;
        metadata: unknown;
        recorded_at: Date;
      }>(
        `SELECT turn_id, trace_id, stage, elapsed_ms, operation_key, observation_index, metadata, recorded_at
        FROM handovr_m1.discovery_events WHERE project_id = $1 AND interview_id = $2
        AND ($5::boolean IS FALSE OR EXISTS (SELECT 1 FROM handovr_m1.interviews i WHERE i.project_id=$1 AND i.id=$2
          AND i.state->>'consentStatus'='granted' AND i.withdrawn_at IS NULL))
        ORDER BY recorded_at DESC, trace_id, observation_index DESC, event_id LIMIT $3 OFFSET $4`,
        [project, interview, bounded, offset, page.requireConsent === true],
      );
      return rows.map((row) => ({
        ...row,
        metadata: row.metadata
          ? observationMetadataSchema.parse(row.metadata)
          : null,
      }));
    },
    databaseBudget(),
  );
}
