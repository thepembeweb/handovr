import type { FastifyReply, FastifyRequest } from "fastify";
import { type OperationFailure } from "@handovr/contracts";

const errors = {
  invalid_input: [400, "Check the highlighted request fields."],
  unauthenticated: [401, "Sign in to continue."],
  login_invalid: [401, "Username or password is incorrect."],
  csrf_denied: [403, "Request origin or session verification failed."],
  access_denied: [403, "This action is unavailable for your account."],
  login_limited: [429, "Too many sign-in attempts. Wait before trying again."],
  not_found: [404, "The requested resource is unavailable."],
  scope_mismatch: [404, "The requested resource is unavailable."],
  revision_conflict: [
    409,
    "The resource changed. Refresh and make a new decision.",
  ],
  duplicate: [409, "The action conflicts with an existing request."],
  invalid_state: [409, "The current state does not allow this action."],
  invitation_expired: [409, "The invitation has expired."],
  invitation_locked: [409, "The invitation has been locked."],
  invitation_consumed: [409, "The invitation was already used."],
  consent_required: [
    409,
    "Evidence is unavailable until consent and processing eligibility are established.",
  ],
  consent_withdrawn: [
    409,
    "Evidence is unavailable because consent was withdrawn.",
  ],
  invalid_source: [409, "The current source is no longer eligible."],
  lease_lost: [409, "The job authority expired."],
  generation_unavailable: [503, "Artifact generation is unavailable."],
  voice_unavailable: [503, "Voice setup is unavailable."],
  persistence_failure: [
    503,
    "Studio could not complete the request. Check the current state.",
  ],
  commit_unconfirmed: [
    503,
    "The change was not confirmed. Refresh to check its outcome.",
  ],
  budget_exhausted: [
    503,
    "The operation could not complete within its time limit.",
  ],
} as const satisfies Record<
  OperationFailure | string,
  readonly [number, string]
>;
export type StudioFailure = keyof typeof errors;

export class StudioError extends Error {
  constructor(
    readonly code: StudioFailure,
    readonly fields?: string[],
  ) {
    super(errors[code][1]);
  }

  send(request: FastifyRequest, reply: FastifyReply) {
    return reply.code(errors[this.code][0]).send({
      error: {
        code: this.code,
        message: this.message,
        correlationId: request.headers["x-correlation-id"],
        ...(this.fields?.length && { fields: this.fields }),
      },
    });
  }
}

export function unwrap<T>(
  result: { ok: true; value: T } | { ok: false; code: OperationFailure },
) {
  if (!result.ok) throw new StudioError(result.code);
  return result.value;
}
