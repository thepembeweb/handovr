import { discoveryAbort } from "./runtime-types.js";

// The owner chooses the start of the budget and checks it before side effects.
export function createDiscoveryModelDeadline(
  cancellation: AbortSignal,
  timeoutMs: number,
  reason:
    | typeof discoveryAbort.model_deadline
    | typeof discoveryAbort.runtime_deadline,
  startedAt: number,
) {
  const deadline = new AbortController();
  const signal = AbortSignal.any([cancellation, deadline.signal]);
  const expiresAt = startedAt + timeoutMs;
  const expire = () => {
    if (!signal.aborted) deadline.abort(reason);
  };
  const isActive = () => {
    if (performance.now() >= expiresAt) expire();
    return !signal.aborted;
  };
  let onAbort: (() => void) | undefined;
  const interrupted = new Promise<undefined>((resolve) => {
    onAbort = () => resolve(undefined);
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
  const timer = setTimeout(
    expire,
    Math.max(0, Math.ceil(expiresAt - performance.now())),
  );
  return {
    signal,
    isActive,
    interrupted,
    timedOut: () => deadline.signal.aborted,
    close() {
      clearTimeout(timer);
      if (onAbort) signal.removeEventListener("abort", onAbort);
    },
  };
}
