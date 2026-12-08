import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

export const invitationDigits = 12;

export function newInvitationCode() {
  return randomInt(10 ** invitationDigits)
    .toString()
    .padStart(invitationDigits, "0");
}

export function invitationVerifier(
  secret: string,
  invitationId: string,
  code: string,
) {
  return createHmac("sha256", secret)
    .update(JSON.stringify([invitationId, code]))
    .digest();
}

export function matchesInvitation(
  secret: string,
  invitationId: string,
  code: string,
  verifier: Buffer,
) {
  return timingSafeEqual(
    invitationVerifier(secret, invitationId, code),
    verifier,
  );
}
