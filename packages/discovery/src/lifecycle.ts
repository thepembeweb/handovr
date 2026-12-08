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
  connecting: [
    "awaiting_consent",
    "active",
    "failed",
    "cancelled",
    "interrupted",
  ],
  awaiting_consent: ["active", "cancelled", "failed", "interrupted"],
  active: ["completed", "interrupted", "processing", "failed", "cancelled"],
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
    ["completed", "failed", "cancelled", "review_ready"].includes(from)
  ) {
    return { allowed: true, code: "TERMINAL_DUPLICATE" };
  }
  if (to === "active" && !consentGranted) {
    return { allowed: false, code: "CONSENT_REQUIRED" };
  }
  if (allowedTransitions[from].includes(to)) {
    return { allowed: true, code: "OK" };
  }
  return { allowed: false, code: "INVALID_TRANSITION" };
}
