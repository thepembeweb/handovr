import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  createDiscoveryExecutor,
  discoveryPromptVersion,
  type DiscoveryAnalysisModel,
  type DiscoveryFailure,
  type DiscoveryObservation,
  type DiscoveryTurnRequest,
} from "@handovr/discovery/runtime";
import type { OperationFailure } from "@handovr/contracts";
import { transaction } from "../voice/postgres.js";
import type { VoiceSettings } from "../voice/settings.js";
import { openAiDiscoveryModel } from "./model-adapter.js";
import { PostgresDiscoveryRepository } from "./postgres-adapter.js";
import { readQuestionControl } from "./questions.js";
import { databaseBudget } from "./records.js";
import { recordRecoveryObservation } from "./telemetry.js";
import {
  createVoiceDiscoveryHandler,
  type VoiceDiscoveryOutcome,
} from "./voice-adapter.js";

function authorityFailure(code: OperationFailure): DiscoveryFailure {
  switch (code) {
    case "consent_required":
    case "consent_withdrawn":
    case "persistence_failure":
      return code;
    case "invalid_state":
      return "lifecycle_closed";
    case "scope_mismatch":
      return "scope_conflict";
    case "revision_conflict":
    case "duplicate":
      return "revision_conflict";
    default:
      return "authority_lost";
  }
}

type TraceScope = Pick<
  DiscoveryTurnRequest,
  "projectId" | "interviewId" | "turnId"
>;
const traceKey = (scope: TraceScope) =>
  JSON.stringify([scope.projectId, scope.interviewId, scope.turnId]);

export function createDurableVoiceDiscovery(
  pool: Pool,
  settings: VoiceSettings,
  scriptedModel?: DiscoveryAnalysisModel,
) {
  const repository = new PostgresDiscoveryRepository(pool);
  const model =
    scriptedModel ??
    openAiDiscoveryModel({
      apiKey: settings.OPENAI_API_KEY,
      profile: settings.OPENAI_DISCOVERY_PROFILE,
    });
  const observations = new Map<string, DiscoveryObservation[]>();
  const execute = createDiscoveryExecutor({
    repository,
    model,
    modelTimeoutMs: settings.OPENAI_TIMEOUT_MS,
    observe(event) {
      observations.get(traceKey(event))?.push(event);
    },
  });
  const recovery = async (
    input: DiscoveryTurnRequest,
    signal: AbortSignal,
    outcome: Extract<VoiceDiscoveryOutcome, { kind: "operation_recovery" }>,
  ): Promise<VoiceDiscoveryOutcome> => {
    if (!signal.aborted)
      await recordRecoveryObservation(pool, input, outcome.state).catch(() => {
        console.warn(
          JSON.stringify({ event: "discovery_recovery_telemetry_unconfirmed" }),
        );
      });
    return signal.aborted ? { kind: "cancelled" } : outcome;
  };
  const recover = async (
    input: DiscoveryTurnRequest,
    signal: AbortSignal,
  ): Promise<VoiceDiscoveryOutcome> => {
    const recovered = await repository.reconcile(input, signal);
    if (signal.aborted) return { kind: "cancelled" };
    switch (recovered.kind) {
      case "committed":
      case "finished":
        return recovery(input, signal, {
          kind: "operation_recovery",
          state: recovered.kind,
          progress: recovered.progress,
        });
      case "unresolved":
        return recovery(input, signal, {
          kind: "operation_recovery",
          state: "unresolved",
        });
      case "conflict":
        return { kind: "failure", reason: "revision_conflict" };
      default:
        return recovery(input, signal, {
          kind: "operation_recovery",
          state: "unavailable",
        });
    }
  };
  return createVoiceDiscoveryHandler(
    async (input, control) => {
      const reservationStarted = performance.now();
      const reservation = await repository.reserve(input, control.signal);
      const reservationElapsed = performance.now() - reservationStarted;
      if (control.signal.aborted) return { kind: "cancelled" };
      if (!reservation.ok)
        return { kind: "failure", reason: authorityFailure(reservation.code) };
      if (
        reservation.value.kind === "committed" ||
        reservation.value.kind === "finished"
      )
        return recovery(input, control.signal, {
          kind: "operation_recovery",
          state: reservation.value.kind,
          progress: reservation.value.progress,
        });
      if (reservation.value.kind === "in_progress")
        return recovery(input, control.signal, {
          kind: "operation_recovery",
          state: "in_progress",
        });
      if (reservation.value.kind !== "acquired")
        return recover(input, control.signal);
      const request = reservation.value.request;
      const key = traceKey(input);
      const traceId = randomUUID();
      const events: DiscoveryObservation[] = [];
      const timing = (event: string, elapsedMs: number, outcome: string) =>
        events.push({
          event,
          elapsedMs,
          outcome,
          traceId,
          projectId: request.projectId,
          interviewId: request.interviewId,
          turnId: request.turnId,
          promptVersion: discoveryPromptVersion,
          modelId: model.modelId,
          ...(model.modelProfileId && { modelProfileId: model.modelProfileId }),
        });
      timing("operation_reserved", reservationElapsed, "completed");
      observations.set(key, events);
      try {
        const questionsStarted = performance.now();
        const questions = await transaction(
          pool,
          (client) => readQuestionControl(client, request),
          databaseBudget(control.signal),
        ).catch((error: unknown) => {
          timing(
            "question_control_loaded",
            performance.now() - questionsStarted,
            control.signal.aborted ? "cancelled" : "failed",
          );
          throw error;
        });
        timing(
          "question_control_loaded",
          performance.now() - questionsStarted,
          "completed",
        );
        const outcome = await execute(request, {
          ...control,
          traceId,
          ...questions,
          beforeModel: () =>
            repository.beginInvocation(
              request,
              control.signal,
              model.modelId,
              discoveryPromptVersion,
            ),
        });
        if (outcome.kind === "cancelled" || control.signal.aborted)
          return outcome.kind === "cancelled" ? outcome : { kind: "cancelled" };
        if (
          outcome.kind === "replay" ||
          (outcome.kind === "failure" &&
            outcome.reason === "commit_unconfirmed")
        )
          return recover(request, control.signal);
        const settlementStarted = performance.now();
        const settled = await repository.settle(
          request,
          outcome,
          control.signal,
        );
        timing(
          "decision_settled",
          performance.now() - settlementStarted,
          settled.ok ? "completed" : "failed",
        );
        if (control.signal.aborted) return { kind: "cancelled" };
        if (settled.ok)
          return { ...outcome, decisionKey: request.idempotencyKey };
        if (settled.code === "persistence_failure") {
          console.warn(
            JSON.stringify({ event: "discovery_settlement_unconfirmed" }),
          );
          return recover(request, control.signal);
        }
        return { kind: "failure", reason: authorityFailure(settled.code) };
      } finally {
        observations.delete(key);
        const diagnosticsStarted = performance.now();
        const confirmed = await repository
          .recordObservation(request, events)
          .then(
            () => true,
            () => {
              console.warn(
                JSON.stringify({ event: "discovery_telemetry_unconfirmed" }),
              );
              return false;
            },
          );
        try {
          control.onDiagnosticsWritten?.(
            performance.now() - diagnosticsStarted,
            confirmed,
          );
        } catch {
          // Socket diagnostics are supplementary to both the receipt and speech.
        }
      }
    },
    (session, eventId, signal) =>
      repository.findCommittedTurnId(session, eventId, signal),
  );
}
