import {
  persistFinalTurnInputSchema,
  type PersistFinalTurnInput,
  type TurnChanges,
} from "@handovr/contracts";
import {
  assertInterviewDiscoveryAllowed,
  validateTransition,
} from "./lifecycle.js";
import type { OperationResult } from "./ports.js";
import type {
  ClosureReason,
  DiscoveryCompletionAssessment,
  DiscoveryRepositoryPort,
  DiscoveryTurnRequest,
} from "./runtime-types.js";
import {
  readValidatedTurnApplication,
  validateTurnApplicationPreconditions,
  type AuthoritativeTurnContext,
  type ValidatedTurnApplication,
} from "./turn-application.js";

type Snapshot = Omit<
  AuthoritativeTurnContext,
  "currentTurnId" | "idempotencyKey"
>;
type Scope = Pick<DiscoveryTurnRequest, "projectId" | "interviewId">;
type Admission = PersistFinalTurnInput &
  Pick<DiscoveryTurnRequest, "sessionId">;
type Simulation = {
  snapshot: Snapshot;
  liveUntil: number;
  admitted: Map<string, string>;
  commits: Map<string, TurnChanges>;
  closure?: {
    reason: ClosureReason | "withdrawn";
    completion?: DiscoveryCompletionAssessment | undefined;
  };
};

const scopeKey = ({ projectId, interviewId }: Scope) =>
  JSON.stringify([projectId, interviewId]);

export class SimulatedDiscoveryRepository implements DiscoveryRepositoryPort {
  readonly #interviews = new Map<string, Simulation>();

  constructor(private readonly now: () => number = Date.now) {}

  addInterview(snapshot: Snapshot, liveUntil: number): void {
    const key = scopeKey({
      projectId: snapshot.project.id,
      interviewId: snapshot.interview.id,
    });
    if (this.#interviews.has(key))
      throw new Error("Duplicate simulated interview");
    if (!Number.isFinite(liveUntil))
      throw new Error("Invalid simulated session deadline");
    this.#interviews.set(key, {
      snapshot: structuredClone(snapshot),
      liveUntil,
      admitted: new Map(),
      commits: new Map(),
    });
  }

  inspect(scope: Scope): Snapshot | undefined {
    const snapshot = this.#interviews.get(scopeKey(scope))?.snapshot;
    return snapshot && structuredClone(snapshot);
  }

  inspectClosure(scope: Scope): Simulation["closure"] {
    return structuredClone(this.#interviews.get(scopeKey(scope))?.closure);
  }

  admitTurn({
    sessionId,
    ...raw
  }: Admission): OperationResult<DiscoveryTurnRequest> {
    const parsed = persistFinalTurnInputSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, code: "scope_mismatch" };
    const {
      projectId,
      interviewId,
      idempotencyKey,
      expectedInterviewRevision,
      turn,
    } = parsed.data;
    const record = this.#interviews.get(scopeKey({ projectId, interviewId }));
    if (!record) return { ok: false, code: "not_found" };

    const { snapshot } = record;
    let consentedAt: number;
    try {
      consentedAt = Date.parse(
        assertInterviewDiscoveryAllowed(snapshot.interview).consentedAt,
      );
    } catch {
      return { ok: false, code: "consent_required" };
    }
    if (
      snapshot.interview.providerCall?.sessionId !== sessionId ||
      this.now() >= record.liveUntil
    )
      return { ok: false, code: "lease_lost" };
    if (snapshot.interview.revision !== expectedInterviewRevision)
      return { ok: false, code: "revision_conflict" };
    if (
      Date.parse(turn.timestamp) < consentedAt ||
      Date.parse(turn.timestamp) >= record.liveUntil
    )
      return { ok: false, code: "invalid_state" };

    const priorId = record.admitted.get(idempotencyKey);
    const admittedTurn = snapshot.turns.find((item) => item.id === turn.id);
    if (priorId) {
      if (
        priorId !== turn.id ||
        JSON.stringify(admittedTurn) !== JSON.stringify(turn)
      )
        return { ok: false, code: "duplicate" };
    } else {
      if (
        admittedTurn ||
        snapshot.turns.some((item) => item.sequence === turn.sequence)
      )
        return { ok: false, code: "duplicate" };
      record.snapshot = { ...snapshot, turns: [...snapshot.turns, turn] };
      record.admitted.set(idempotencyKey, turn.id);
    }
    return {
      ok: true,
      value: {
        projectId,
        interviewId,
        sessionId,
        expectedInterviewRevision,
        idempotencyKey,
        turnId: turn.id,
      },
    };
  }

  async loadTurn(input: DiscoveryTurnRequest, signal: AbortSignal) {
    const result = this.#findTurn(input, signal);
    if (!result.ok) return result;
    const record = result.value;
    return {
      ok: true as const,
      value: structuredClone({
        context: this.#turnContext(record, input),
        liveUntil: record.liveUntil,
        previousCommit: record.commits.get(input.idempotencyKey),
      }),
    };
  }

  async applyTurnChanges(
    command: ValidatedTurnApplication,
    input: DiscoveryTurnRequest,
    signal: AbortSignal,
  ): Promise<OperationResult<TurnChanges>> {
    let data;
    try {
      data = readValidatedTurnApplication(command);
    } catch {
      return { ok: false, code: "invalid_state" };
    }
    const result = this.#findTurn(input, signal);
    if (!result.ok) return result;
    const record = result.value;
    const context = this.#turnContext(record, input);
    const { interview } = context;
    if (interview.consentStatus !== "granted")
      return { ok: false, code: "consent_required" };
    if (interview.status !== "active")
      return { ok: false, code: "invalid_state" };
    if (this.now() >= record.liveUntil)
      return { ok: false, code: "lease_lost" };
    if (interview.revision !== input.expectedInterviewRevision)
      return { ok: false, code: "revision_conflict" };
    if (record.commits.has(input.idempotencyKey))
      return { ok: false, code: "duplicate" };
    try {
      validateTurnApplicationPreconditions(command, context);
    } catch {
      return { ok: false, code: "revision_conflict" };
    }

    const changes = data.input.changes;
    const changedGaps = new Set(changes.gaps.map((gap) => gap.id));
    const snapshot = {
      ...record.snapshot,
      claims: [...context.claims, ...changes.claims],
      gaps: [
        ...context.gaps.filter((gap) => !changedGaps.has(gap.id)),
        ...changes.gaps,
      ],
      contradictions: [...context.contradictions, ...changes.contradictions],
      discovery: changes.discovery,
    };
    const observed = structuredClone(changes);
    if (signal.aborted || this.now() >= record.liveUntil)
      return { ok: false, code: "lease_lost" };
    // Both writes are synchronous and isolated from other calls in this adapter.
    record.snapshot = snapshot;
    record.commits.set(input.idempotencyKey, changes);
    return { ok: true, value: observed };
  }

  finish(
    scope: Scope,
    sessionId: string,
    reason: ClosureReason | "withdrawn",
    completion?: DiscoveryCompletionAssessment,
  ): boolean {
    const record = this.#interviews.get(scopeKey(scope));
    const interview = record?.snapshot.interview;
    if (
      !record ||
      !interview ||
      interview.providerCall?.sessionId !== sessionId ||
      interview.status !== "active"
    )
      return false;
    const status = reason === "withdrawn" ? "cancelled" : "completed";
    if (!validateTransition(interview.status, status).allowed) return false;
    record.closure = structuredClone({ reason, completion });
    const at = new Date(this.now()).toISOString();
    record.snapshot = {
      ...record.snapshot,
      interview: {
        ...interview,
        status,
        consentStatus:
          reason === "withdrawn" ? "withdrawn" : interview.consentStatus,
        terminationReason:
          reason === "withdrawn"
            ? "cancelled"
            : reason === "duration_expired"
              ? "timeout"
              : "completed",
        endedAt: at,
        updatedAt: at,
        revision: interview.revision + 1,
      },
    };
    return true;
  }

  #findTurn(
    input: DiscoveryTurnRequest,
    signal: AbortSignal,
  ): OperationResult<Simulation> {
    const record = this.#interviews.get(scopeKey(input));
    if (signal.aborted) return { ok: false, code: "lease_lost" };
    if (!record) return { ok: false, code: "scope_mismatch" };
    if (record.snapshot.interview.providerCall?.sessionId !== input.sessionId)
      return { ok: false, code: "lease_lost" };
    if (record.admitted.get(input.idempotencyKey) !== input.turnId)
      return { ok: false, code: "not_found" };
    return { ok: true, value: record };
  }

  #turnContext(
    record: Simulation,
    { turnId, idempotencyKey }: DiscoveryTurnRequest,
  ): AuthoritativeTurnContext {
    return { ...record.snapshot, currentTurnId: turnId, idempotencyKey };
  }
}
