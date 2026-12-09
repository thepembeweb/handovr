import { remainingMs, type VoiceDeadline } from "../voice/deadline.js";
import {
  artifactResponseReserveMs,
  generationFunctionDurationSeconds,
} from "../voice/settings.js";
import { artifactLimits } from "./artifact-context.js";

export const minimumProviderWindowMs = 500;
export const minimumPublicationWindowMs = 500;
export const artifactTelemetryMs = 250;

export function generationDeadline(
  configuredMs: number | undefined,
  platformAt: number | undefined,
  signal: AbortSignal | undefined,
): VoiceDeadline {
  const now = performance.now();
  const at = Math.min(
    now + (configuredMs ?? artifactLimits.deadlineMs),
    now + artifactLimits.deadlineMs,
    (platformAt ?? now + generationFunctionDurationSeconds * 1000) -
      artifactResponseReserveMs,
    now + artifactLimits.leaseMs,
  );
  return { at, ...(signal && { signal }) };
}

export function generationDbBudget(
  deadline?: VoiceDeadline,
  capMs = 2500,
): VoiceDeadline {
  return {
    at: Math.min(performance.now() + capMs, deadline?.at ?? Infinity),
    ...(deadline?.signal && { signal: deadline.signal }),
  };
}

export function hasGenerationTime(
  deadline: VoiceDeadline,
  minimumMs: number,
): boolean {
  return !deadline.signal?.aborted && remainingMs(deadline) >= minimumMs;
}
