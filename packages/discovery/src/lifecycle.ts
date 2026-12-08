import { interviewSchema } from "@handovr/contracts";

export function assertInterviewDiscoveryAllowed(
  interview: unknown,
): NonNullable<ReturnType<typeof interviewSchema.parse>["consentRecord"]> {
  const parsed = interviewSchema.parse(interview);
  if (
    parsed.status !== "active" ||
    parsed.consentStatus !== "granted" ||
    !parsed.consentDisclosureVersion ||
    !parsed.consentRecord
  ) {
    throw new Error(
      "Live discovery requires an active interview with granted consent",
    );
  }
  return parsed.consentRecord;
}

export const interviewStatuses = [
  "created",
  "connecting",
  "awaiting_consent",
  "active",
  "completed",
  "interrupted",
  "processing",
  "review_ready",
  "failed",
  "cancelled",
] as const;
export type InterviewStatus = (typeof interviewStatuses)[number];

export type LifecycleAction =
  | "connect"
  | "request_consent"
  | "grant_consent"
  | "start"
  | "complete"
  | "interrupt"
  | "process"
  | "review_ready"
  | "fail"
  | "cancel";

export const allowedTransitions: Record<
  InterviewStatus,
  readonly InterviewStatus[]
> = {
  created: ["connecting", "awaiting_consent", "cancelled", "failed"],
  connecting: ["awaiting_consent", "failed", "cancelled", "interrupted"],
  awaiting_consent: ["active", "cancelled", "failed", "interrupted"],
  active: ["completed", "interrupted", "failed", "cancelled"],
  completed: ["processing"],
  interrupted: ["processing", "failed", "cancelled"],
  processing: ["review_ready", "failed"],
  review_ready: [],
  failed: [],
  cancelled: [],
};

export interface LifecycleResult {
  allowed: boolean;
  code: "INVALID_TRANSITION" | "CONSENT_REQUIRED" | "TERMINAL_DUPLICATE" | "OK";
}

export function validateTransition(
  from: InterviewStatus,
  to: InterviewStatus,
  consentGranted = false,
): LifecycleResult {
  if (
    from === to &&
    [
      "completed",
      "interrupted",
      "failed",
      "cancelled",
      "review_ready",
    ].includes(from)
  ) {
    return { allowed: true, code: "TERMINAL_DUPLICATE" };
  }
  if (
    (from === "processing" &&
      ["completed", "interrupted", "cancelled"].includes(to)) ||
    (from === "review_ready" &&
      ["completed", "interrupted", "cancelled", "failed"].includes(to))
  ) {
    return { allowed: false, code: "TERMINAL_DUPLICATE" };
  }
  if (to === "active" && !consentGranted) {
    return { allowed: false, code: "CONSENT_REQUIRED" };
  }
  if (allowedTransitions[from].includes(to)) {
    return { allowed: true, code: "OK" };
  }
  return { allowed: false, code: "INVALID_TRANSITION" };
}

export function validateTerminalNotification(
  current: InterviewStatus,
  notification: "completed" | "interrupted" | "failed" | "cancelled",
): { action: "close" | "ignore" | "reject"; code: LifecycleResult["code"] } {
  if (
    [
      "processing",
      "review_ready",
      "completed",
      "interrupted",
      "failed",
      "cancelled",
    ].includes(current)
  ) {
    return { action: "ignore", code: "TERMINAL_DUPLICATE" };
  }
  const result = validateTransition(current, notification);
  return result.allowed
    ? { action: "close", code: result.code }
    : { action: "reject", code: result.code };
}
