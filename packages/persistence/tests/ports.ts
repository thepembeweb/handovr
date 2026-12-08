import type { PersistencePorts } from "@handovr/persistence";
import type {
  JobClaimInput,
  InvitationAdmissionInput,
  ApplyTurnChangesInput,
} from "@handovr/contracts";

async function checkPublicPorts(
  ports: PersistencePorts,
  admission: InvitationAdmissionInput,
  lease: JobClaimInput,
  unvalidated: ApplyTurnChangesInput,
): Promise<void> {
  const admitted = await ports.interviews.admit(admission);
  if (!admitted.ok && admitted.code === "invitation_expired") return;
  const claimed = await ports.jobs.claim(lease);
  if (!claimed.ok && claimed.code === "lease_lost") return;
  const result = await ports.jobs.complete({
    jobId: lease.jobId,
    leaseToken: lease.leaseToken,
    now: lease.now,
    idempotencyKey: "operation:one",
  });
  if (
    !result.ok &&
    (result.code === "duplicate" || result.code === "revision_conflict")
  )
    return;
  // @ts-expect-error A fenced completion requires a lease token and idempotency key.
  await ports.jobs.complete({ jobId: lease.jobId, now: lease.now });
  // @ts-expect-error Structurally parsed changes do not constitute an issued command.
  await ports.claims.applyTurnChanges(unvalidated);
}
void checkPublicPorts;
