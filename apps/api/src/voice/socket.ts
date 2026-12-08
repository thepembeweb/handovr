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
import type { CompletedTurnDiscovery } from "../discovery/voice-adapter.js";
import type {
  DiscoveryOutcome,
  DiscoveryQuestion,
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
  private discoveryQuestions: DiscoveryQuestion[] = [];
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

  private invalidate() {
    this.epoch++;
    if (this.generation) {
      clearTimeout(this.generation.timer);
      this.generation.controller.abort();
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
    if (this.phase === "closing") return;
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
      if (this.phase === "establishing")
        this.provisional.set(sequence, { event, arrival });
      else if (this.binding)
        this.capture(this.binding, sequence, event, arrival);
      const epoch = this.invalidate();
      this.enqueue(async () => {
        const receipt = this.receipts.get(sequence);
        if (this.phase === "active" && this.binding && receipt)
          await this.handleEvidence(this.binding, receipt, arrival, epoch);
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
      this.invalidate();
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
      await this.speak(session, sequence, this.epoch, introduction);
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
  ) {
    this.resetSilence();
    const persisted = await this.repository.persistAcceptedEvidence(
      session,
      [receipt],
      () => this.mayWriteEvidence(),
      this.activeBudget(this.evidenceAbort.signal),
    );
    this.receipts.delete(receipt.sequence);
    if (!persisted.includes(receipt.eventId)) return;
    const { sequence, text } = receipt;
    this.trace("voice_sme_turn", { sequence });
    if (this.phase !== "active") return;
    this.utterances = [...this.utterances.slice(-3), text];
    if (!this.current(epoch)) return;
    if (
      !this.discovery &&
      this.modelRequests >= this.options.VOICE_MAX_MODEL_REQUESTS
    ) {
      this.finish("budget");
      return;
    }
    void this.answer(session, receipt, arrival, epoch, this.utterances).catch(
      () => {
        if (this.current(epoch)) this.finish("error");
      },
    );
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
  ) {
    if (!this.canStartModel(epoch)) return;
    if (!(await this.repository.isLive(session, this.activeBudget()))) {
      if (this.current(epoch)) this.finishAuthorityLoss(session);
      return;
    }
    if (!this.canStartModel(epoch)) return;

    const generation: Generation = { controller: new AbortController() };
    this.generation = generation;
    this.watchEligibility(session, generation);
    const requestsRemaining =
      this.options.VOICE_MAX_MODEL_REQUESTS - this.modelRequests;
    this.modelRequests++;
    const started = Date.now();
    this.trace("voice_model_start", {
      sequence,
      transcriptToRequestMs: started - arrival,
      modelRequestCount: this.modelRequests,
    });
    const releaseGeneration = () => {
      clearTimeout(generation.timer);
      if (this.generation === generation) this.generation = undefined;
      generation.controller.abort();
    };
    if (this.discovery) {
      const outcome = await this.discovery(
        { session, eventId },
        {
          signal: generation.controller.signal,
          questions: this.discoveryQuestions,
          requestsRemaining,
          consecutiveFailures: this.discoveryFailures,
        },
      ).finally(releaseGeneration);
      await this.respondToDiscovery(session, sequence, epoch, outcome);
      return;
    }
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
    outcome: DiscoveryOutcome,
  ) {
    if (
      !this.current(epoch) ||
      outcome.kind === "cancelled" ||
      outcome.kind === "replay"
    )
      return;
    this.trace("voice_discovery_outcome", {
      sequence,
      outcome: outcome.kind,
      ...("reason" in outcome ? { reason: outcome.reason } : {}),
    });
    if (outcome.kind === "close") {
      if (outcome.speech)
        await this.speak(session, sequence, epoch, outcome.speech);
      if (this.current(epoch))
        this.finish(
          outcome.reason === "duration_expired" ? "timeout" : "discovery",
        );
      return;
    }
    if (outcome.kind === "failure" && outcome.close) {
      await this.speak(
        session,
        sequence,
        epoch,
        "I’m having trouble processing the answers. We’ll end here for now.",
      );
      if (this.current(epoch)) this.finish("discovery");
      return;
    }
    if (outcome.kind === "failure" && !outcome.question) {
      if (
        [
          "authority_lost",
          "consent_withdrawn",
          "consent_required",
          "lifecycle_closed",
        ].includes(outcome.reason)
      )
        this.finishAuthorityLoss(session);
      return;
    }
    const { question } = outcome;
    if (!question) return;
    this.discoveryFailures =
      outcome.kind === "failure" ? this.discoveryFailures + 1 : 0;
    await this.speak(
      session,
      sequence,
      epoch,
      question.speech,
      Date.now(),
      () => {
        this.discoveryQuestions = [
          ...this.discoveryQuestions.slice(-11),
          question,
        ];
      },
    );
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
    onSent?: () => void,
  ) {
    const id = "assistant:" + session.sessionSid + "_" + sequence;
    if (!this.current(epoch)) return;
    const persisted = await this.repository.persistTurn(
      session,
      id,
      "assistant",
      speech,
      new Date().toISOString(),
      this.activeBudget(),
    );
    if (!persisted || !this.current(epoch)) return;
    await this.repository.output(
      session,
      id,
      () => {
        if (!this.current(epoch)) return false;
        this.send(session, "speak", sequence, id, speech);
        this.lastOutput = id;
        onSent?.();
        this.trace("voice_first_text", {
          sequence,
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
    this.invalidate();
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
