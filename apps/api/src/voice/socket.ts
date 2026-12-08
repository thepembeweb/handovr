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
import {
  normalizeRelayEvent,
  relayEventSchema,
  relayMessage,
  validHandshake,
  type RelayEvent,
} from "./protocol.js";
import { effectiveSessionSeconds, type VoiceSettings } from "./settings.js";
import type { Session, VoiceRepository } from "./store.js";

const introduction =
  "I’m Handovr, your AI interviewer. What work process would you like to walk me through?";
const fallback = "Could you tell me what happens next in that process?";
const closeReason = {
  disconnect: ["interrupted", "interruption"],
  timeout: ["completed", "timeout"],
  silence: ["completed", "completed"],
  budget: ["completed", "completed"],
  withdraw: ["cancelled", "cancelled"],
  error: ["failed", "provider_error"],
  shutdown: ["interrupted", "interruption"],
} as const;

type Generation = { controller: AbortController; timer?: NodeJS.Timeout };

class RelayConnection {
  private session: Session | undefined;
  private queue: Promise<void> = Promise.resolve();
  private pending = 0;
  private ended = false;
  private terminalSent = false;
  private sequence = 0;
  private epoch = 0;
  private generation: Generation | undefined;
  private readonly monitoring = new Set<Promise<void>>();
  private readonly receipts = new Map<number, AcceptedEvidence>();
  private withdrawalSequence: number | undefined;
  private liveDeadline = Infinity;
  private drainDeadline = 0;
  private shutdownDeadline = Infinity;
  private lastOutput?: string;
  private utterances: string[] = [];
  private modelRequests = 0;
  private authenticating = setTimeout(() => this.finish("error"), 6000);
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
    this.log.info({ event, traceId: this.session?.traceId, ...metadata });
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
      this.ended &&
      (!this.session ||
        this.terminalSent ||
        this.withdrawalSequence !== undefined)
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
    const event = relayEventSchema.safeParse(value);
    if (!event.success) {
      this.trace("voice_invalid_frame");
      this.finish("error");
      return;
    }
    if (event.data.type === "dtmf" && event.data.digit === "9") {
      this.withdrawalSequence = ++this.sequence;
      this.receipts.clear();
      this.finish("withdraw");
      return;
    }
    if (this.ended) return;
    if (performance.now() >= this.liveDeadline) {
      this.finish("timeout");
      return;
    }
    if (this.pending >= evidenceQueueLimit || this.sequence >= 1024) {
      this.trace("voice_invalid_frame");
      this.finish("error");
      return;
    }
    const arrival = Date.now();
    const sequence = ++this.sequence;
    const prompt =
      this.session && event.data.type === "prompt" && event.data.last
        ? normalizeRelayEvent(
            this.session,
            sequence,
            new Date(arrival).toISOString(),
            event.data,
          )
        : undefined;
    const receipt =
      this.session && prompt?.type === "final_transcript"
        ? acceptEvidence(this.session, prompt)
        : undefined;
    if (receipt) this.receipts.set(sequence, receipt);
    const epoch =
      event.data.type === "interrupt" ||
      (event.data.type === "prompt" && event.data.last)
        ? this.invalidate()
        : this.epoch;
    const interrupted =
      event.data.type === "interrupt" ? this.lastOutput : undefined;
    this.pending++;
    this.queue = this.queue
      .then(async () => {
        if (
          this.ended &&
          !(
            event.data.type === "setup" && this.withdrawalSequence !== undefined
          )
        )
          return;
        if (receipt && this.session) {
          await this.handleEvidence(this.session, receipt, arrival, epoch);
        } else {
          await this.handle(event.data, sequence, arrival, interrupted);
        }
      })
      .catch(() => this.finish("error"))
      .finally(() => {
        this.pending--;
      });
  }

  private async handle(
    event: RelayEvent,
    sequence: number,
    arrival: number,
    interrupted: string | undefined,
  ) {
    const timestamp = new Date(arrival).toISOString();
    if (event.type === "setup") {
      if (
        this.session ||
        sequence !== 1 ||
        event.accountSid !== this.options.TWILIO_ACCOUNT_SID
      ) {
        this.finish("error");
        return;
      }
      this.session = await this.repository.start(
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
      );
      if (!this.session) {
        this.finish("error");
        return;
      }
      if (this.ended) return;
      clearTimeout(this.authenticating);
      normalizeRelayEvent(this.session, sequence, timestamp, event);
      this.trace("voice_setup");
      const remaining = Math.max(0, this.session.liveUntil - Date.now());
      this.liveDeadline = performance.now() + remaining;
      this.duration = setTimeout(() => this.finish("timeout"), remaining);
      this.resetSilence();
      await this.speak(this.session, sequence, this.epoch, introduction);
      return;
    }
    if (!this.session) {
      this.finish("error");
      return;
    }
    const session = this.session;
    const normalized = normalizeRelayEvent(session, sequence, timestamp, event);
    if (normalized?.type === "provider_error") {
      this.trace("voice_provider_error");
      this.finish("error");
    }
    if (normalized?.type === "interruption") {
      this.trace("voice_interruption");
      if (interrupted) await this.repository.interrupt(session, interrupted);
      this.resetSilence();
    }
  }

  private mayWriteEvidence() {
    return (
      this.withdrawalSequence === undefined &&
      (!this.ended || performance.now() < this.drainDeadline)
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
    );
    this.receipts.delete(receipt.sequence);
    if (!persisted.includes(receipt.eventId)) return;
    const { sequence, text } = receipt;
    this.trace("voice_sme_turn", { sequence });
    if (this.ended) return;
    this.utterances = [...this.utterances.slice(-3), text];
    if (!this.current(epoch)) return;
    if (this.modelRequests >= this.options.VOICE_MAX_MODEL_REQUESTS) {
      this.finish("budget");
      return;
    }
    void this.answer(session, sequence, arrival, epoch, this.utterances).catch(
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
      !this.ended &&
      performance.now() < this.liveDeadline &&
      this.epoch === epoch &&
      this.socket.readyState === WebSocket.OPEN
    );
  }

  private async answer(
    session: Session,
    sequence: number,
    arrival: number,
    epoch: number,
    utterances: readonly string[],
  ) {
    if (!this.canStartModel(epoch)) return;
    if (!(await this.repository.isLive(session))) {
      if (this.current(epoch)) this.finish("disconnect");
      return;
    }
    if (!this.canStartModel(epoch)) return;

    const generation: Generation = { controller: new AbortController() };
    this.generation = generation;
    this.watchEligibility(session, generation);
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
    ).finally(() => {
      clearTimeout(generation.timer);
      if (this.generation === generation) this.generation = undefined;
    });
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

  private canStartModel(epoch: number) {
    return (
      this.current(epoch) &&
      this.liveDeadline - performance.now() >
        this.options.OPENAI_TIMEOUT_MS + 250
    );
  }

  private watchEligibility(session: Session, generation: Generation) {
    generation.timer = setTimeout(() => {
      if (this.generation !== generation) return;
      const check = this.repository
        .isLive(session)
        .then(
          (live) => {
            if (this.generation !== generation) return;
            if (live) this.watchEligibility(session, generation);
            else {
              this.trace("voice_model_authority_lost");
              this.finish(
                performance.now() >= this.liveDeadline
                  ? "timeout"
                  : "disconnect",
              );
            }
          },
          () => {
            if (this.generation !== generation) return;
            this.trace("voice_model_authority_check_failure");
            this.finish("disconnect");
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
  ) {
    const id = "assistant:" + session.sessionSid + "_" + sequence;
    if (!this.current(epoch)) return;
    const persisted = await this.repository.persistTurn(
      session,
      id,
      "assistant",
      speech,
      new Date().toISOString(),
    );
    if (!persisted || !this.current(epoch)) return;
    await this.repository.output(session, id, () => {
      if (!this.current(epoch)) return false;
      this.send(session, "speak", sequence, id, speech);
      this.lastOutput = id;
      this.trace("voice_first_text", {
        sequence,
        ...(responseAt === undefined
          ? {}
          : { responseToOutboundMs: Date.now() - responseAt }),
      });
      return true;
    });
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
    if (this.ended) return;
    this.ended = true;
    this.trace("voice_input_closed", { reason });
    this.shutdownDeadline = Math.min(
      performance.now() + 10000,
      this.upgradedAt + this.options.VOICE_RUNTIME_MAX_SECONDS * 1000 - 1000,
    );
    if (reason !== "withdraw" && reason !== "error")
      this.drainDeadline = Math.min(
        performance.now() + evidenceDrainMs,
        this.liveDeadline + evidenceDrainMs,
        this.shutdownDeadline,
      );
    this.invalidate();
    clearTimeout(this.silence);
    clearTimeout(this.duration);
    clearTimeout(this.authenticating);
    clearInterval(this.heartbeat);
    const persist = async () => {
      try {
        if (this.session) {
          const [status, termination] = closeReason[reason];
          if (reason === "disconnect")
            normalizeRelayEvent(
              this.session,
              this.sequence + 1,
              new Date().toISOString(),
              { type: "disconnected" },
            );
          if (this.withdrawalSequence === undefined) {
            const batch = [...this.receipts.values()];
            this.receipts.clear();
            if (batch.length && this.mayWriteEvidence()) {
              try {
                const stored = await this.repository.persistAcceptedEvidence(
                  this.session,
                  batch,
                  () => this.mayWriteEvidence(),
                );
                this.trace("voice_evidence_drain", {
                  accepted: batch.length,
                  stored: stored.length,
                });
              } catch {
                this.trace("voice_evidence_drain_failure", {
                  accepted: batch.length,
                });
              }
            }
            if (this.withdrawalSequence === undefined) {
              if (performance.now() >= this.shutdownDeadline)
                throw new Error("Closure budget exhausted");
              try {
                await this.repository.end(
                  this.session.callSid,
                  status,
                  termination,
                  this.session,
                );
              } catch (error) {
                // A privacy event can arrive while the ordinary termination write is in flight.
                if (this.withdrawalSequence === undefined) throw error;
              }
            }
          }
          const finalReason =
            this.withdrawalSequence === undefined ? reason : "withdraw";
          if (this.withdrawalSequence !== undefined) {
            await this.recordWithdrawal(this.session, this.withdrawalSequence);
          }
          this.terminalSent = true;
          this.trace(
            finalReason === "timeout" ? "voice_duration_cap" : "voice_closed",
            { reason: finalReason },
          );
          if (
            this.socket.readyState === WebSocket.OPEN &&
            performance.now() < this.shutdownDeadline
          ) {
            this.send(
              this.session,
              "end_session",
              this.sequence + 1,
              "command:end",
              finalReason,
            );
            // Twilio closes the relay after the end message and runs the Connect action.
            this.socketClose = setTimeout(() => this.socket.terminate(), 1000);
            return;
          }
        }
      } catch {
        this.trace("voice_close_failure", { reason });
      }
      this.terminalSent = true;
      if (this.socket.readyState === WebSocket.OPEN) {
        this.socket.close(1008);
        this.socketClose = setTimeout(() => this.socket.terminate(), 1000);
      }
    };
    this.queue = this.queue.then(persist);
  }

  private async recordWithdrawal(session: Session, sequence: number) {
    for (
      let attempt = 0;
      attempt < 2 && performance.now() < this.shutdownDeadline;
      attempt++
    ) {
      try {
        if (await this.repository.withdrawConsent(session, sequence)) return;
        break;
      } catch {
        if (attempt === 0) await delay(100);
      }
    }
    this.trace("voice_withdrawal_unconfirmed");
    throw new Error("Withdrawal persistence unconfirmed");
  }

  async settled() {
    await this.queue;
    await Promise.all(this.monitoring);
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
