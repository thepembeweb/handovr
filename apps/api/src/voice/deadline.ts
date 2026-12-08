export type VoiceDeadline = Readonly<{ at: number; signal?: AbortSignal }>;

export function remainingMs(deadline: VoiceDeadline) {
  return Math.max(0, Math.floor(deadline.at - performance.now()));
}

export const minimumWriteMs = 100;
export const setupWindowMs = 6000;
const shutdownWindowMs = 10000;
const transportMarginMs = 1000;
const terminalReserveMs = 3500;
const infrastructureMarginMs = 500;

export function shutdownDeadlines(
  functionEnd: number,
  liveEnd: number,
  evidenceWindowMs: number,
) {
  const now = performance.now();
  const transport = {
    at: Math.min(now + shutdownWindowMs, functionEnd - infrastructureMarginMs),
  };
  const terminal = { at: transport.at - transportMarginMs };
  const evidence = {
    at: Math.min(
      now + evidenceWindowMs,
      liveEnd + evidenceWindowMs,
      terminal.at - terminalReserveMs,
    ),
  };
  return { transport, terminal, evidence };
}
