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
import { createVoiceDiscoveryHandler } from "./voice-adapter.js";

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
      model: settings.OPENAI_MODEL,
      timeoutMs: settings.OPENAI_TIMEOUT_MS,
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
  return createVoiceDiscoveryHandler(
    async (input, control) => {
      const reservation = await repository.reserve(input, control.signal);
      if (control.signal.aborted) return { kind: "cancelled" };
      if (!reservation.ok)
        return { kind: "failure", reason: authorityFailure(reservation.code) };
      if (reservation.value.kind === "committed")
        return { kind: "replay", committed: reservation.value.result };
      if (reservation.value.kind !== "acquired") return { kind: "cancelled" };
      const request = reservation.value.request;
      const key = traceKey(input);
      const events: DiscoveryObservation[] = [];
      observations.set(key, events);
      try {
        const questions = await transaction(
          pool,
          (client) => readQuestionControl(client, request),
          databaseBudget(control.signal),
        );
        const outcome = await execute(request, {
          ...control,
          ...questions,
          beforeModel: () =>
            repository.beginInvocation(
              request,
              control.signal,
              model.modelId,
              discoveryPromptVersion,
            ),
        });
        if (
          outcome.kind === "failure" &&
          outcome.reason === "commit_unconfirmed"
        ) {
          const reconciled = await repository.reconcile(request);
          if (reconciled.kind === "committed")
            return { kind: "replay", committed: reconciled.result };
          return outcome;
        }
        await repository.settle(request, outcome).catch(() => {
          console.warn(
            JSON.stringify({ event: "discovery_settlement_unconfirmed" }),
          );
        });
        return outcome;
      } finally {
        observations.delete(key);
        if (events.length)
          await repository.recordObservation(request, events).catch(() => {
            console.warn(
              JSON.stringify({ event: "discovery_telemetry_unconfirmed" }),
            );
          });
      }
    },
    (session, eventId, signal) =>
      repository.findCommittedTurnId(session, eventId, signal),
  );
}
