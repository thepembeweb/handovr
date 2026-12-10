import type { FastifyInstance, FastifyBaseLogger } from "fastify";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { voiceCommandSchema } from "@handovr/contracts";
import { setTimeout as delay } from "node:timers/promises";
import {
  acceptEvidence,
  evidenceDrainMs,
  evidenceQueueLimit,
  type AcceptedEvidence,
} from "./evidence.js";
import type { VoiceModel } from "./model.js";
import type { DiscoveryClosure } from "../discovery/handoff.js";
import type {
  CompletedTurnDiscovery,
  VoiceDiscoveryOutcome,
} from "../discovery/voice-adapter.js";
import {
  assessCallerIntent,
  callerClosingSpeech,
  discoveryAbort,
  discoveryContextLimits,
  minimumCallerControlMs,
  unknownAnswer,
  type DiscoveryQuestion,
  type QuestionAnswerLink,
  type QuestionContext,
} from "@handovr/discovery/runtime";
import {
  normalizeRelayEvent,
  relayEventSchema,
  relayMessage,
  validHandshake,
  type RelayEvent,
} from "./protocol.js";
import { effectiveSessionSeconds, type VoiceSettings } from "./settings.js";
import {
  UnconfirmedSetup,
  type Session,
  type VoiceRepository,
} from "./store.js";
import {
  minimumWriteMs,
  remainingMs,
  setupWindowMs,
  shutdownDeadlines,
  type VoiceDeadline,
} from "./deadline.js";

const introduction =
  "I’m Handovr, your AI interviewer. What work process would you like to walk me through?";
const fallback = "Could you tell me what happens next in that process?";
const closeReason = {
  disconnect: ["interrupted", "interruption"],
  timeout: ["completed", "timeout"],
  silence: ["completed", "completed"],
  budget: ["completed", "completed"],
  discovery: ["completed", "completed"],
  withdraw: ["cancelled", "cancelled"],
  error: ["failed", "provider_error"],
  shutdown: ["interrupted", "interruption"],
} as const;

type Generation = { controller: AbortController; timer?: NodeJS.Timeout };
type Phase =
  | "awaiting_setup"
  | "establishing"
  | "active"
  | "closing"
  | "closed";
type Prompt = Extract<RelayEvent, { type: "prompt" }>;

class RelayConnection {
  private binding: Session | undefined;
  private phase: Phase = "awaiting_setup";
  private setupRunning = false;
  private readonly setupAbort = new AbortController();
  private readonly evidenceAbort = new AbortController();
  private readonly provisional = new Map<
    number,
    { event: Prompt; arrival: number }
  >();
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  private sequence = 0;
  private epoch = 0;
  private generation: Generation | undefined;
  private readonly monitoring = new Set<Promise<void>>();
  private readonly receipts = new Map<number, AcceptedEvidence>();
  private withdrawalSequence: number | undefined;
  private liveDeadline = Infinity;
  private deadlines: ReturnType<typeof shutdownDeadlines> | undefined;
  private lastOutput?: string;
  private utterances: string[] = [];
  private modelRequests = 0;
  private discoveryFailures = 0;
  private discoveryClosure?: DiscoveryClosure;
  private readonly discoveryQuestions: DiscoveryQuestion[] = [];
  private recentExchanges: QuestionAnswerLink[] = [];
  private lastQuestion: QuestionContext | undefined;
  private callerStopping = false;
  private authenticating = setTimeout(() => {
    this.trace("voice_setup_timeout");
    this.finish("error");
  }, setupWindowMs);
  private duration?: NodeJS.Timeout;
  private silence?: NodeJS.Timeout;
  private heartbeat?: NodeJS.Timeout;
  private socketClose?: NodeJS.Timeout;

  constructor(
    private readonly socket: WebSocket,
    private readonly options: VoiceSettings,
    private readonly repository: VoiceRepository,
    private readonly model: VoiceModel,
    private readonly log: FastifyBaseLogger,
    private readonly upgradedAt: number,
    private readonly discovery?: CompletedTurnDiscovery,
  ) {
    socket.on("message", (data, binary) => this.receive(data, binary));
    socket.on("error", () => this.finish("error"));
    socket.on("close", () => {
      clearTimeout(this.socketClose);
      this.finish("disconnect");
    });
    let heartbeatReceived = true;
    socket.on("pong", () => {
      heartbeatReceived = true;
    });
    this.heartbeat = setInterval(() => {
      if (!heartbeatReceived) {
        this.finish("disconnect");
        return;
      }
      heartbeatReceived = false;
      if (socket.readyState === WebSocket.OPEN) socket.ping();
    }, 20000);
  }

  private trace(event: string, metadata: Record<string, string | number> = {}) {
    this.log.info({ event, traceId: this.binding?.traceId, ...metadata });
  }

  private invalidate(reason: symbol) {
    this.epoch++;
    if (this.generation) {
      clearTimeout(this.generation.timer);
      this.generation.controller.abort(reason);
    }
    this.generation = undefined;
    return this.epoch;
  }

  private receive(data: RawData, binary: boolean) {
    if (
      this.phase === "closed" ||
      (this.phase === "closing" &&
        ((!this.binding && !this.setupRunning) ||
          this.withdrawalSequence !== undefined))
    )
      return;
    let value: unknown;
    try {
      if (binary || !Buffer.isBuffer(data)) throw Error();
      value = JSON.parse(data.toString("utf8"));
    } catch {
      this.finish("error");
      return;
    }
    const parsed = relayEventSchema.safeParse(value);
    if (!parsed.success) {
      this.trace("voice_invalid_frame");
      this.finish("error");
      return;
    }
    const event = parsed.data;
    if (event.type === "dtmf" && event.digit === "9") {
      if (this.binding || this.setupRunning)
        this.withdrawalSequence = ++this.sequence;
      else this.trace("voice_withdrawal_without_authority");
      this.evidenceAbort.abort();
      this.receipts.clear();
      this.discardProvisional("withdrawal");
      this.finish("withdraw");
      return;
    }
    if (this.phase === "closing" || this.callerStopping) return;
    if (performance.now() >= this.liveDeadline) {
      this.finish("timeout");
      return;
    }
    if (this.pending >= evidenceQueueLimit || this.sequence >= 1024) {
      this.trace("voice_invalid_frame", { category: "queue_limit" });
      this.finish("error");
      return;
    }
    const arrival = Date.now();
    const sequence = ++this.sequence;
    if (event.type === "setup") {
      if (
        this.phase !== "awaiting_setup" ||
        event.accountSid !== this.options.TWILIO_ACCOUNT_SID
      ) {
        this.trace("voice_setup_rejected", { category: "binding" });
        this.finish("error");
        return;
      }
      this.phase = "establishing";
      this.enqueue(() => this.establish(event, arrival, sequence));
      return;
    }
    if (this.phase === "awaiting_setup") {
      this.trace("voice_setup_required");
      this.finish("error");
      return;
    }

    if (event.type === "prompt") {
      if (!event.last) return;
      this.trace("voice_final_prompt", { sequence });
      if (this.phase === "establishing")
        this.provisional.set(sequence, { event, arrival });
      else if (this.binding)
        this.capture(this.binding, sequence, event, arrival);
      const precedingQuestion = this.lastQuestion;
      this.lastQuestion = undefined;
      const epoch = this.invalidate(discoveryAbort.caller_interruption);
      this.enqueue(async () => {
        const receipt = this.receipts.get(sequence);
        if (this.phase === "active" && this.binding && receipt)
          await this.handleEvidence(
            this.binding,
            receipt,
            arrival,
            epoch,
            precedingQuestion,
          );
      });
      return;
    }
    if (event.type === "error") {
      this.trace("voice_provider_error");
      this.finish("error");
      return;
    }
    if (event.type === "interrupt" && this.phase === "active" && this.binding) {
      const session = this.binding;
      const interrupted = this.lastOutput;
      if (this.lastQuestion)
        this.lastQuestion = { ...this.lastQuestion, interrupted: true };
      this.invalidate(discoveryAbort.caller_interruption);
      this.enqueue(async () => {
        if (this.phase !== "active") return;
        normalizeRelayEvent(
          session,
          sequence,
          new Date(arrival).toISOString(),
          event,
        );
        this.trace("voice_interruption");
        if (interrupted)
          await this.repository.interrupt(
            session,
            interrupted,
            this.activeBudget(),
          );
        this.resetSilence();
      });
    }
  }

  private enqueue(work: () => Promise<void>) {
    this.pending++;
    this.queue = this.queue
      .then(work)
      .catch(() =>
        this.finish(
          performance.now() >= this.liveDeadline ? "timeout" : "error",
        ),
      )
      .finally(() => {
        this.pending--;
      });
  }

  private async establish(
    event: Extract<RelayEvent, { type: "setup" }>,
    arrival: number,
    sequence: number,
  ) {
    const deadline = {
      at: this.upgradedAt + setupWindowMs,
      signal: this.setupAbort.signal,
    };
    const canActivate = () =>
      this.phase === "establishing" &&
      this.socket.readyState === WebSocket.OPEN &&
      remainingMs(deadline) > 0;
    if (!canActivate()) return;
    this.setupRunning = true;
    try {
      this.binding = await this.repository.start(
        event.callSid,
        event.sessionId,
        event.customParameters.binding,
        (requested, maximum) =>
          effectiveSessionSeconds(
            this.options,
            requested,
            maximum,
            performance.now() - this.upgradedAt,
          ),
        { canActivate, deadline },
      );
      if (!canActivate()) return;
      if (
        !this.binding ||
        !(await this.repository.isLive(this.binding, deadline))
      ) {
        this.trace("voice_setup_rejected", { category: "authority" });
        this.finish("error");
        return;
      }
      if (!canActivate()) return;

      const session = this.binding;
      this.phase = "active";
      clearTimeout(this.authenticating);
      normalizeRelayEvent(
        session,
        sequence,
        new Date(arrival).toISOString(),
        event,
      );
      this.trace("voice_setup");
      const remaining = Math.max(0, session.liveUntil - Date.now());
      this.liveDeadline = performance.now() + remaining;
      this.duration = setTimeout(() => this.finish("timeout"), remaining);
      let rejected = 0;
      for (const [frameSequence, frame] of this.provisional) {
        if (
          frame.arrival <= session.startedAt ||
          !this.capture(session, frameSequence, frame.event, frame.arrival)
        )
          rejected++;
      }
      this.provisional.clear();
      if (rejected)
        this.trace("voice_setup_prompt_rejected", {
          category: "evidence_boundary",
          count: rejected,
        });
      this.resetSilence();
      await this.speak(
        session,
        sequence,
        this.epoch,
        introduction,
        undefined,
        this.discovery
          ? {
              intent: "explore_dimension",
              key: "opening:process",
              speech: introduction,
            }
          : undefined,
      );
    } catch (error) {
      if (error instanceof UnconfirmedSetup) {
        // A staged attempt is only a cleanup target. The store checks its persisted trace.
        this.binding = error.attempt;
        this.trace("voice_setup_commit_unconfirmed");
      } else {
        this.trace("voice_setup_rejected", {
          category: "interrupted_or_database",
        });
      }
      this.finish("error");
    } finally {
      this.setupRunning = false;
    }
  }

  private capture(
    session: Session,
    sequence: number,
    event: Prompt,
    arrival: number,
  ) {
    const prompt = normalizeRelayEvent(
      session,
      sequence,
      new Date(arrival).toISOString(),
      event,
    );
    const receipt =
      prompt?.type === "final_transcript"
        ? acceptEvidence(session, prompt)
        : undefined;
    if (!receipt) return false;
    this.receipts.set(sequence, receipt);
    return true;
  }

  private discardProvisional(category: string) {
    if (this.provisional.size) {
      this.trace("voice_setup_prompt_rejected", {
        category,
        count: this.provisional.size,
      });
      this.provisional.clear();
    }
  }

  private activeBudget(signal?: AbortSignal): VoiceDeadline {
    return {
      at: Math.min(performance.now() + 2500, this.liveDeadline),
      ...(signal ? { signal } : {}),
    };
  }

  private mayWriteEvidence() {
    return (
      this.withdrawalSequence === undefined &&
      (this.phase === "active" ||
        (this.phase === "closing" &&
          !!this.deadlines &&
          remainingMs(this.deadlines.evidence) > 0))
    );
  }

  private async handleEvidence(
    session: Session,
    receipt: AcceptedEvidence,
    arrival: number,
    epoch: number,
    precedingQuestion?: QuestionContext,
  ) {
    this.resetSilence();
    const started = performance.now();
    const persisted = await this.repository.persistAcceptedEvidence(
      session,
      [receipt],
      () => this.mayWriteEvidence(),
      this.activeBudget(this.evidenceAbort.signal),
      this.options.VOICE_DISCOVERY_MODE === "durable"
        ? precedingQuestion?.assistantEventId
        : undefined,
    );
    this.receipts.delete(receipt.sequence);
    if (!persisted.includes(receipt.eventId)) return;
    const { sequence, text } = receipt;
    this.trace("voice_sme_turn", {
      sequence,
      evidenceWriteMs: performance.now() - started,
    });
    if (this.phase !== "active") return;
    this.utterances = [...this.utterances.slice(-3), text];
    let callerControl = false;
    if (this.discovery) {
      const asked = precedingQuestion?.question;
      const attemptIndex = asked ? this.discoveryQuestions.indexOf(asked) : -1;
      if (
        asked &&
        attemptIndex >= 0 &&
        precedingQuestion?.delivery === "pending" &&
        !precedingQuestion.interrupted
      )
        this.discoveryQuestions[attemptIndex] = {
          ...asked,
          answer: unknownAnswer(text) ? "unknown" : "answered",
        };
      if (this.callerStopping || this.withdrawalSequence !== undefined) return;
      const direction = assessCallerIntent(
        text,
        this.options.VOICE_DISCOVERY_MODE === "durable"
          ? undefined
          : precedingQuestion,
      );
      callerControl = direction !== "continue";
      if (direction === "stop") {
        // This decision comes from an admitted final transcript. A later prompt
        // may have superseded its generation but cannot revoke the stop.
        const stoppingEpoch = this.invalidate(
          discoveryAbort.caller_interruption,
        );
        this.callerStopping = true;
        await this.closeOnCallerStop(
          session,
          receipt,
          stoppingEpoch,
          precedingQuestion,
        );
        return;
      }
    }
    if (!this.current(epoch)) return;
    if (
      !this.discovery &&
      this.modelRequests >= this.options.VOICE_MAX_MODEL_REQUESTS
    ) {
      this.finish("budget");
      return;
    }
    void this.answer(
      session,
      receipt,
      arrival,
      epoch,
      this.utterances,
      precedingQuestion,
      callerControl,
    ).catch(() => {
      if (this.current(epoch)) this.finish("error");
    });
  }

  private resetSilence() {
    clearTimeout(this.silence);
    this.silence = setTimeout(
      () => this.finish("silence"),
      this.options.VOICE_SILENCE_SECONDS * 1000,
    );
  }

  private current(epoch: number) {
    return (
      this.phase === "active" &&
      performance.now() < this.liveDeadline &&
      this.epoch === epoch &&
      this.socket.readyState === WebSocket.OPEN
    );
  }

  private async answer(
    session: Session,
    { sequence, eventId }: AcceptedEvidence,
    arrival: number,
    epoch: number,
    utterances: readonly string[],
    precedingQuestion?: QuestionContext,
    callerControl = false,
  ) {
    const eligible = () =>
      this.current(epoch) &&
      (this.options.VOICE_DISCOVERY_MODE === "durable" ||
        callerControl ||
        this.canStartModel(epoch));
    if (!eligible()) return;
    if (!(await this.repository.isLive(session, this.activeBudget()))) {
      if (this.current(epoch)) this.finishAuthorityLoss(session);
      return;
    }
    if (!eligible()) return;

    const generation: Generation = { controller: new AbortController() };
    this.generation = generation;
    this.watchEligibility(session, generation);
    const requestsRemaining =
      this.options.VOICE_MAX_MODEL_REQUESTS - this.modelRequests;
    const releaseGeneration = () => {
      clearTimeout(generation.timer);
      if (this.generation === generation) this.generation = undefined;
      generation.controller.abort();
    };
    if (this.discovery) {
      const durable = this.options.VOICE_DISCOVERY_MODE === "durable";
      if (!durable && !callerControl && requestsRemaining > 0)
        this.modelRequests++;
      const outcome: VoiceDiscoveryOutcome = await this.discovery(
        { session, eventId },
        {
          signal: generation.controller.signal,
          questions: [...this.discoveryQuestions],
          onDiagnosticsWritten: (elapsedMs, confirmed) =>
            this.trace("voice_discovery_diagnostics_write", {
              sequence,
              elapsedMs,
              outcome: confirmed ? "confirmed" : "unconfirmed",
            }),
          requestsRemaining: callerControl ? 0 : requestsRemaining,
          onModelRequested: durable
            ? () => {
                this.modelRequests++;
              }
            : undefined,
          consecutiveFailures: this.discoveryFailures,
          precedingQuestion,
          recentExchanges: this.recentExchanges,
          modelWindowAvailable: () => this.canStartModel(epoch),
          controlWindowAvailable: () =>
            this.current(epoch) &&
            remainingMs({ at: this.liveDeadline }) >= minimumCallerControlMs,
          onResolvedTurn: (turnId) => {
            if (precedingQuestion && this.current(epoch))
              this.recentExchanges = [
                ...this.recentExchanges.slice(
                  -(discoveryContextLimits.recentTurns - 1),
                ),
                { answerTurnId: turnId, preceding: precedingQuestion },
              ];
          },
        },
      )
        .catch(() => ({
          kind: "failure" as const,
          reason: "commit_unconfirmed" as const,
        }))
        .finally(releaseGeneration);
      await this.respondToDiscovery(session, sequence, epoch, outcome);
      return;
    }
    this.modelRequests++;
    const started = Date.now();
    this.trace("voice_model_start", {
      sequence,
      transcriptToRequestMs: started - arrival,
      modelRequestCount: this.modelRequests,
    });
    const result = await this.model(
      utterances,
      generation.controller.signal,
    ).finally(releaseGeneration);
    const responseAt = Date.now();
    if (result.ok) {
      const { inputTokens, outputTokens, estimatedMicroUsd } = result;
      this.trace("voice_model_response", {
        sequence,
        requestToResponseMs: responseAt - started,
        inputTokens,
        outputTokens,
        estimatedMicroUsd,
      });
    } else {
      this.trace("voice_model_failure", { sequence, category: result.reason });
    }
    if (!this.current(epoch)) return;
    await this.speak(
      session,
      sequence,
      epoch,
      result.ok ? result.speech : fallback,
      responseAt,
    );
  }

  private async respondToDiscovery(
    session: Session,
    sequence: number,
    epoch: number,
    outcome: VoiceDiscoveryOutcome,
  ) {
    if (!this.current(epoch)) return;
    this.trace("voice_discovery_outcome", {
      sequence,
      outcome: outcome.kind,
      ...("reason" in outcome ? { reason: outcome.reason } : {}),
      ...("completion" in outcome && outcome.completion
        ? {
            disposition: outcome.completion.disposition,
            ...(outcome.completion.coverageScore === undefined
              ? {}
              : { coverage: outcome.completion.coverageScore }),
            unresolvedCriticalGaps:
              outcome.completion.unresolvedCriticalGapIds.length,
            unresolvedContradictions:
              outcome.completion.unresolvedContradictionIds.length,
          }
        : {}),
    });
    let question: DiscoveryQuestion;
    switch (outcome.kind) {
      case "cancelled":
      case "replay":
        // A cancelled generation and an already-applied replay own no speech.
        return;
      case "operation_recovery": {
        if (outcome.state === "in_progress") return;
        const closure = outcome.progress?.decision;
        if (closure && "closure" in closure && closure.closure) {
          if (closure.closure.reason === "caller_stop")
            this.callerStopping = true;
          await this.closeDiscovery(
            session,
            sequence,
            epoch,
            closure.closure.reason === "duration_expired"
              ? "timeout"
              : "discovery",
            undefined,
            { ...closure.closure, sourceRevision: closure.discoveryRevision },
          );
          return;
        }
        const delivery = outcome.progress?.assistant?.delivery;
        if (
          delivery === "pending" ||
          delivery === "partially_delivered" ||
          delivery === "confirmed_delivered"
        )
          return;
        await this.closeDiscovery(session, sequence, epoch, "discovery");
        return;
      }
      case "close":
        if (outcome.reason === "caller_stop") this.callerStopping = true;
        await this.closeDiscovery(
          session,
          sequence,
          epoch,
          outcome.reason === "duration_expired" ? "timeout" : "discovery",
          outcome.speech ??
            (outcome.reason === "request_budget"
              ? "Thank you for your time. We need to finish here."
              : undefined),
          {
            reason: outcome.reason,
            completion: outcome.completion,
            sourceRevision: outcome.committed?.discovery.revision,
          },
          outcome.decisionKey,
        );
        return;
      case "failure":
        this.discoveryFailures++;
        switch (outcome.reason) {
          case "consent_withdrawn":
            this.finish("withdraw");
            return;
          case "authority_lost":
          case "consent_required":
          case "lifecycle_closed":
            this.finishAuthorityLoss(session);
            return;
          case "revision_conflict":
          case "scope_conflict":
          case "persistence_failure":
          case "commit_unconfirmed":
          case "configuration_error":
          case "timeout":
          case "rate_limit":
          case "provider_unavailable":
          case "invalid_output":
          case "invalid_evidence":
          case "invalid_claim_reference":
          case "context_budget":
            if (!outcome.question || outcome.close) {
              await this.closeDiscovery(
                session,
                sequence,
                epoch,
                "discovery",
                "I’m having trouble continuing the interview. We’ll finish here for now.",
                outcome.close
                  ? {
                      reason: outcome.close,
                      completion: outcome.completion,
                      sourceRevision: outcome.committed?.discovery.revision,
                    }
                  : undefined,
                outcome.decisionKey,
              );
              return;
            }
            question = outcome.question;
        }
        break;
      case "continue":
      case "clarify_intent":
      case "resume_discovery":
        if (outcome.kind === "continue") this.discoveryFailures = 0;
        question = outcome.question;
        break;
    }
    if (
      (outcome.kind === "clarify_intent" ||
        outcome.kind === "resume_discovery") &&
      remainingMs({ at: this.liveDeadline }) < minimumCallerControlMs
    ) {
      this.finish("timeout");
      return;
    }
    const sent = await this.speak(
      session,
      sequence,
      epoch,
      question.speech,
      Date.now(),
      question,
      outcome.decisionKey,
    );
    if (!sent && this.current(epoch)) this.finishAuthorityLoss(session);
  }

  private async closeOnCallerStop(
    session: Session,
    { sequence, eventId }: AcceptedEvidence,
    epoch: number,
    precedingQuestion?: QuestionContext,
  ) {
    // Synchronize the already-admitted evidence with the discovery adapter
    // when there is room for a bounded authority lookup. Closing does not
    // depend on that adapter's timing or on an available model request.
    let fallbackCause = "insufficient_budget";
    let closingSpeech: string | undefined = callerClosingSpeech;
    if (this.discovery && remainingMs({ at: this.liveDeadline }) > 500) {
      const controller = new AbortController();
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(250),
      ]);
      const generation = { controller };
      this.generation = generation;
      let outcome: VoiceDiscoveryOutcome | undefined;
      try {
        outcome = await Promise.race([
          this.discovery(
            { session, eventId },
            {
              signal,
              questions: this.discoveryQuestions,
              precedingQuestion,
              requestsRemaining: 0,
              consecutiveFailures: this.discoveryFailures,
            },
          ),
          new Promise<undefined>((resolve) =>
            signal.addEventListener("abort", () => resolve(undefined), {
              once: true,
            }),
          ),
        ]);
      } catch {
        // The transport may still close using the durably accepted transcript.
      } finally {
        fallbackCause =
          signal.reason instanceof DOMException &&
          signal.reason.name === "TimeoutError"
            ? "settlement_deadline"
            : "unsettled";
        if (this.generation === generation) this.generation = undefined;
        controller.abort();
      }
      if (outcome?.kind === "operation_recovery") {
        const recorded = outcome.progress?.decision;
        if (recorded && "closure" in recorded && recorded.closure) {
          await this.respondToDiscovery(session, sequence, epoch, outcome);
          return;
        }
        // Keep the admitted stop even when recovery finds no settled closure.
        // Speech may already have been submitted by the owner of the operation.
        closingSpeech = undefined;
      }
      if (
        (outcome?.kind === "close" && outcome.reason === "caller_stop") ||
        (outcome?.kind === "failure" &&
          [
            "authority_lost",
            "consent_withdrawn",
            "consent_required",
            "lifecycle_closed",
          ].includes(outcome.reason))
      ) {
        await this.respondToDiscovery(session, sequence, epoch, outcome);
        return;
      }
    }
    if (!this.current(epoch)) return;
    this.trace("voice_discovery_outcome", {
      sequence,
      outcome: "close",
      reason: "caller_stop",
      ...(this.discovery && { fallbackCause }),
    });
    await this.closeDiscovery(
      session,
      sequence,
      epoch,
      "discovery",
      closingSpeech,
      { reason: "caller_stop", callerStopEventId: eventId },
    );
  }

  private async closeDiscovery(
    session: Session,
    sequence: number,
    epoch: number,
    reason: "timeout" | "discovery",
    speech?: string,
    decision?: DiscoveryClosure,
    decisionKey?: string,
  ) {
    if (speech && remainingMs({ at: this.liveDeadline }) >= minimumWriteMs)
      await this.speak(
        session,
        sequence,
        epoch,
        speech,
        undefined,
        undefined,
        decisionKey,
      );
    if (this.current(epoch)) {
      if (decision) this.discoveryClosure = decision;
      this.finish(reason);
    }
  }

  private canStartModel(epoch: number) {
    return (
      this.current(epoch) &&
      this.liveDeadline - performance.now() >
        this.options.OPENAI_TIMEOUT_MS + 250
    );
  }

  private finishAuthorityLoss(session: Session) {
    const expired =
      remainingMs({ at: this.liveDeadline }) === 0 ||
      Date.now() >= session.liveUntil;
    this.finish(expired ? "timeout" : "disconnect");
  }

  private watchEligibility(session: Session, generation: Generation) {
    if (
      remainingMs({ at: this.liveDeadline }) <=
      this.options.VOICE_ELIGIBILITY_CHECK_MS
    )
      return;
    generation.timer = setTimeout(() => {
      if (this.generation !== generation) return;
      const check = this.repository
        .isLive(session, this.activeBudget(generation.controller.signal))
        .then(
          (live) => {
            if (this.generation !== generation) return;
            if (live) this.watchEligibility(session, generation);
            else {
              this.trace("voice_model_authority_lost");
              this.finishAuthorityLoss(session);
            }
          },
          () => {
            if (this.generation !== generation) return;
            this.trace("voice_model_authority_check_failure");
            this.finishAuthorityLoss(session);
          },
        )
        .finally(() => {
          this.monitoring.delete(check);
        });
      this.monitoring.add(check);
    }, this.options.VOICE_ELIGIBILITY_CHECK_MS);
  }

  private async speak(
    session: Session,
    sequence: number,
    epoch: number,
    speech: string,
    responseAt?: number,
    question?: DiscoveryQuestion,
    decisionKey?: string,
  ) {
    const id = "assistant:" + session.sessionSid + "_" + sequence;
    if (!this.current(epoch)) return false;
    if (question)
      this.lastQuestion = {
        question,
        assistantEventId: id,
        delivery: "generated",
        interrupted: false,
      };
    const persistedAt = performance.now();
    const persisted = await this.repository.persistTurn(
      session,
      id,
      "assistant",
      speech,
      new Date().toISOString(),
      this.activeBudget(),
      this.options.VOICE_DISCOVERY_MODE === "durable" ? question : undefined,
      decisionKey,
    );
    if (!persisted || !this.current(epoch)) return false;
    this.trace("voice_assistant_persisted", {
      sequence,
      elapsedMs: performance.now() - persistedAt,
    });
    const submissionStarted = performance.now();
    return this.repository.output(
      session,
      id,
      () => {
        if (!this.current(epoch)) return false;
        this.send(session, "speak", sequence, id, speech);
        this.lastOutput = id;
        if (question) {
          this.lastQuestion = {
            question,
            assistantEventId: id,
            delivery: "pending",
            interrupted: false,
          };
          if (!question.key.startsWith("opening:"))
            this.discoveryQuestions.push(question);
        }
        this.trace("voice_first_text", {
          sequence,
          assistantWriteToSubmissionMs: performance.now() - submissionStarted,
          ...(responseAt === undefined
            ? {}
            : { responseToOutboundMs: Date.now() - responseAt }),
        });
        return true;
      },
      this.activeBudget(),
    );
  }

  private send(
    session: Session,
    type: "speak" | "end_session",
    sequence: number,
    commandId: string,
    speechOrReason: string,
  ) {
    const command = voiceCommandSchema.parse({
      type,
      sessionId: "relay:" + session.sessionSid,
      interviewId: session.interviewId,
      sequence,
      commandId,
      ...(type === "speak"
        ? { text: speechOrReason }
        : { reason: speechOrReason }),
    });
    this.socket.send(JSON.stringify(relayMessage(command)), (error) => {
      if (error) this.finish("error");
    });
  }

  finish(reason: keyof typeof closeReason) {
    if (this.phase === "closing" || this.phase === "closed") return;
    this.phase = "closing";
    this.trace("voice_input_closed", { reason });
    const deadlines = shutdownDeadlines(
      this.upgradedAt + this.options.VOICE_RUNTIME_MAX_SECONDS * 1000,
      this.liveDeadline,
      evidenceDrainMs,
    );
    this.deadlines = deadlines;
    if (this.socket.readyState !== WebSocket.CLOSED) {
      this.socketClose = setTimeout(
        () => this.socket.terminate(),
        remainingMs(deadlines.transport),
      );
    }
    this.discardProvisional(reason);
    const abortReason: Partial<Record<keyof typeof closeReason, symbol>> = {
      withdraw: discoveryAbort.consent_withdrawal,
      timeout: discoveryAbort.runtime_deadline,
      shutdown: discoveryAbort.runtime_shutdown,
    };
    this.invalidate(abortReason[reason] ?? discoveryAbort.session_termination);
    this.setupAbort.abort();
    clearTimeout(this.silence);
    clearTimeout(this.duration);
    clearTimeout(this.authenticating);
    clearInterval(this.heartbeat);
    this.queue = this.queue.then(() => this.finalize(reason, deadlines));
  }

  private async finalize(
    reason: keyof typeof closeReason,
    deadlines: ReturnType<typeof shutdownDeadlines>,
  ) {
    const session = this.binding;
    const batch = [...this.receipts.values()];
    this.receipts.clear();
    const [status, termination] = closeReason[reason];
    try {
      if (batch.length && this.withdrawalSequence === undefined) {
        let stored: string[] = [];
        if (
          session &&
          reason !== "withdraw" &&
          reason !== "error" &&
          remainingMs(deadlines.evidence) >= minimumWriteMs
        ) {
          try {
            stored = await this.repository.persistAcceptedEvidence(
              session,
              batch,
              () => this.mayWriteEvidence(),
              { ...deadlines.evidence, signal: this.evidenceAbort.signal },
            );
          } catch {
            this.trace("voice_evidence_drain_failure", {
              accepted: batch.length,
            });
          }
        }
        this.trace(
          stored.length === batch.length
            ? "voice_evidence_drain"
            : "voice_evidence_drain_incomplete",
          {
            accepted: batch.length,
            confirmed: stored.length,
          },
        );
      }
      if (session && this.withdrawalSequence === undefined) {
        try {
          const deadline = {
            at: Math.min(deadlines.terminal.at, performance.now() + 3000),
          };
          if (
            remainingMs(deadline) < minimumWriteMs ||
            !(await this.repository.end(
              session.callSid,
              status,
              termination,
              session,
              undefined,
              deadline,
              this.options.VOICE_DISCOVERY_MODE === "durable"
                ? { ...this.discoveryClosure, transportReason: reason }
                : undefined,
            ))
          ) {
            throw new Error("Ordinary closure not confirmed");
          }
        } catch (error) {
          // A privacy event can arrive while the ordinary close is in flight.
          if (this.withdrawalSequence === undefined) throw error;
        }
      }
      if (this.withdrawalSequence !== undefined) {
        if (session)
          await this.recordWithdrawal(
            session,
            this.withdrawalSequence,
            deadlines.terminal,
          );
        else this.trace("voice_withdrawal_without_authority");
      }
      const finalReason =
        this.withdrawalSequence === undefined ? reason : "withdraw";
      const canSendEnd =
        session &&
        this.phase === "closing" &&
        this.socket.readyState === WebSocket.OPEN &&
        remainingMs(deadlines.transport) >= minimumWriteMs;
      this.phase = "closed";
      if (session)
        this.trace(
          finalReason === "timeout" ? "voice_duration_cap" : "voice_closed",
          { reason: finalReason },
        );
      if (canSendEnd) {
        clearTimeout(this.socketClose);
        this.send(
          session,
          "end_session",
          this.sequence + 1,
          "command:end",
          finalReason,
        );
        this.socketClose = setTimeout(
          () => this.socket.terminate(),
          Math.min(1000, remainingMs(deadlines.transport)),
        );
        return;
      }
    } catch {
      this.trace("voice_close_failure", { reason });
    }
    this.phase = "closed";
    if (this.socket.readyState === WebSocket.OPEN) {
      const remaining = remainingMs(deadlines.transport);
      clearTimeout(this.socketClose);
      if (remaining < minimumWriteMs) this.socket.terminate();
      else {
        this.socket.close(1008);
        this.socketClose = setTimeout(
          () => this.socket.terminate(),
          Math.min(1000, remaining),
        );
      }
    }
  }

  private async recordWithdrawal(
    session: Session,
    sequence: number,
    cutoff: VoiceDeadline,
  ) {
    for (
      let attempt = 0;
      attempt < 2 && remainingMs(cutoff) >= minimumWriteMs;
      attempt++
    ) {
      try {
        const deadline = { at: Math.min(cutoff.at, performance.now() + 1800) };
        if (await this.repository.withdrawConsent(session, sequence, deadline))
          return;
        break;
      } catch {
        if (attempt === 0 && remainingMs(cutoff) > minimumWriteMs + 100)
          await delay(100);
      }
    }
    this.trace("voice_withdrawal_unconfirmed");
    throw new Error("Withdrawal persistence unconfirmed");
  }

  async settled() {
    const transport = this.deadlines?.transport;
    if (!transport) return;
    let timer: NodeJS.Timeout | undefined;
    try {
      const done = await Promise.race([
        this.queue.then(() => Promise.all(this.monitoring)).then(() => true),
        new Promise<false>((resolve) => {
          timer = setTimeout(() => resolve(false), remainingMs(transport));
        }),
      ]);
      if (!done) {
        this.trace("voice_shutdown_unconfirmed");
        this.phase = "closed";
        this.evidenceAbort.abort();
      }
    } finally {
      clearTimeout(timer);
    }
  }

  async shutdown() {
    this.finish("shutdown");
    await this.settled();
    clearTimeout(this.socketClose);
    this.socket.terminate();
  }
}

export function addRelaySocket(
  app: FastifyInstance,
  options: VoiceSettings,
  repository: VoiceRepository,
  model: VoiceModel,
  discovery?: CompletedTurnDiscovery,
) {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 12_288,
    perMessageDeflate: false,
  });
  const connections = new Set<RelayConnection>();
  app.server.on("upgrade", (request, stream, head) => {
    const upgradedAt = performance.now();
    const valid = validHandshake(
      options.PUBLIC_BASE_URL,
      options.TWILIO_AUTH_TOKEN,
      request.url,
      request.headers["x-twilio-signature"],
    );
    app.log.info({ event: "voice_ws_signature", accepted: valid });
    if (!valid || connections.size >= 32 || request.method !== "GET") {
      stream.end(
        "HTTP/1.1 " +
          (valid ? "503 Service Unavailable" : "403 Forbidden") +
          "\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      );
      return;
    }
    wss.handleUpgrade(request, stream, head, (socket) => {
      const call = new RelayConnection(
        socket,
        options,
        repository,
        model,
        app.log,
        upgradedAt,
        discovery,
      );
      connections.add(call);
      socket.once("close", () => {
        void call.settled().finally(() => connections.delete(call));
      });
      app.log.info({ event: "voice_ws_connected" });
    });
  });
  app.addHook("preClose", async () => {
    await Promise.all(Array.from(connections, (call) => call.shutdown()));
    wss.close();
  });
}
