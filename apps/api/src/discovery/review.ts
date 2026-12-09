import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { advanceGeneration } from "./handoff.js";
import {
  artifactSchema,
  claimReviewAuditEventSchema,
  claimReviewInputSchema,
  knowledgeClaimSchema,
  type Artifact,
  type ClaimReviewInput,
  type OperationFailure,
} from "@handovr/contracts";
import {
  claimStatusAfterReview,
  validateClaimEvidence,
  type ArtifactRepository,
  type ClaimRepository,
} from "@handovr/discovery";
import { transaction, VoiceCommitUnconfirmed } from "../voice/postgres.js";
import { canonicalInterview, type InterviewRow } from "../voice/store.js";
import {
  databaseBudget,
  insertClaim,
  readSmeTurns,
  scopeValues,
} from "./records.js";

const failure = (code: OperationFailure) => ({ ok: false as const, code });

export class PostgresClaimReview
  implements Pick<ClaimRepository, "reviewAndInvalidate">
{
  constructor(private readonly pool: Pool) {}

  async reviewAndInvalidate(raw: ClaimReviewInput) {
    const parsed = claimReviewInputSchema.safeParse(raw);
    if (!parsed.success) return failure("scope_mismatch");
    const input = parsed.data;
    const scope = scopeValues(input);
    return transaction(
      this.pool,
      async (client) => {
        const {
          rows: [row],
        } = await client.query<
          InterviewRow & { closed_at: Date; closed_at_text: string }
        >(
          `SELECT i.*, c.closed_at, c.closed_at::text AS closed_at_text FROM handovr_m1.interviews i JOIN handovr_m1.calls c ON c.sid = i.call_sid
          WHERE i.project_id = $1 AND i.id = $2 FOR UPDATE OF i`,
          scope,
        );
        if (!row) return failure("not_found");
        const interview = canonicalInterview(row);
        if (interview.consentStatus !== "granted" || row.withdrawn_at)
          return failure("consent_required");
        if (
          !row.closed_at ||
          !row.session_sid ||
          !row.live_until ||
          !interview.startedAt ||
          !interview.consentRecord?.scopeAccepted ||
          !["completed", "interrupted", "failed"].includes(interview.status)
        )
          return failure("invalid_state");

        const {
          rows: [current],
        } = await client.query<{ payload: unknown; superseded: boolean }>(
          `SELECT c.payload, EXISTS (
            SELECT 1 FROM handovr_m1.claims n WHERE n.project_id = c.project_id AND n.interview_id = c.interview_id AND n.supersedes_id = c.id
          ) AS superseded FROM handovr_m1.claims c WHERE c.project_id = $1 AND c.interview_id = $2 AND c.id = $3`,
          [...scope, input.claimId],
        );
        if (!current) return failure("not_found");
        const claim = knowledgeClaimSchema.parse(current.payload);
        if (current.superseded || claim.revision !== input.expectedRevision)
          return failure("revision_conflict");

        const at = new Date().toISOString();
        const edit =
          input.action.action === "edit" ? input.action.editedValue : undefined;
        const revision = claim.revision + 1;
        const reviewed = knowledgeClaimSchema.parse({
          ...claim,
          revision,
          updatedAt: at,
          reviewStatus: edit
            ? claim.reviewStatus
            : claimStatusAfterReview(input.action.action),
        });
        const result = edit
          ? knowledgeClaimSchema.parse({
              ...claim,
              ...edit,
              id: "claim:" + randomUUID(),
              supersedesClaimId: claim.id,
              revision: 0,
              createdAt: at,
              updatedAt: at,
              reviewStatus: claimStatusAfterReview("edit"),
            })
          : reviewed;
        const turns = await readSmeTurns(client, input, {
          sessionId: row.session_sid,
          from: new Date(
            Math.max(
              Date.parse(interview.startedAt),
              Date.parse(interview.consentRecord.consentedAt),
            ),
          ),
          until:
            row.live_until <= row.closed_at
              ? row.live_until
              : row.closed_at_text,
          through: 2147483647,
        });
        try {
          validateClaimEvidence(result, turns, result.revision);
        } catch {
          return failure("invalid_state");
        }
        const audit = claimReviewAuditEventSchema.parse({
          id: "review:" + randomUUID(),
          projectId: input.projectId,
          interviewId: input.interviewId,
          claimId: claim.id,
          reviewerId: input.reviewer.userId,
          action: input.action.action,
          expectedRevision: claim.revision,
          resultingRevision: revision,
          timestamp: at,
          explanation: input.action.explanation,
        });
        await client.query(
          `UPDATE handovr_m1.claims SET revision = $5, payload = $6
          WHERE project_id = $1 AND interview_id = $2 AND id = $3 AND revision = $4`,
          [...scope, claim.id, claim.revision, revision, reviewed],
        );
        if (edit) await insertClaim(client, result);
        await client.query(
          "INSERT INTO handovr_m1.users (id) VALUES ($1) ON CONFLICT DO NOTHING",
          [audit.reviewerId],
        );
        await client.query(
          `INSERT INTO handovr_m1.claim_reviews (project_id, interview_id, claim_id, resulting_revision, reviewer_id, audit, previous_claim)
          VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [...scope, claim.id, revision, audit.reviewerId, audit, claim],
        );
        const { rows } = await client.query<{ id: string }>(
          `UPDATE handovr_m1.artifacts a SET status = 'stale', payload = a.payload || $4::jsonb
          WHERE a.project_id = $1 AND a.interview_id = $2 AND a.status <> 'stale'
            AND (a.kind = 'knowledge_gap_report' AND a.payload->'generation' ? 'source'
              OR EXISTS (
                SELECT 1 FROM handovr_m1.artifact_claims d WHERE d.project_id = a.project_id
                  AND d.interview_id = a.interview_id AND d.artifact_id = a.id AND d.claim_id = $3
              )) RETURNING a.id`,
          [
            ...scope,
            claim.id,
            {
              reviewStatus: "stale",
              updatedAt: at,
              staleness: {
                stale: true,
                reason: "claim_revision_changed",
                detectedAt: at,
              },
            },
          ],
        );
        await client.query(
          "UPDATE handovr_m1.interviews SET review_revision = review_revision + 1 WHERE project_id = $1 AND id = $2",
          scope,
        );
        await client.query(
          `UPDATE handovr_m1.generation_jobs SET status = 'cancelled', failure = 'source_changed',
            lease_token = NULL, lease_owner = NULL, lease_until = NULL, updated_at = clock_timestamp(), completed_at = clock_timestamp()
          WHERE project_id = $1 AND interview_id = $2 AND status IN ('pending','leased')`,
          scope,
        );
        await advanceGeneration(client, input);
        return {
          ok: true,
          value: {
            claim: result,
            auditEvent: audit,
            staleArtifactIds: rows.map(({ id }) => id).sort(),
          },
        } as const;
      },
      databaseBudget(),
    ).catch((error: unknown) =>
      failure(
        error instanceof VoiceCommitUnconfirmed
          ? "commit_unconfirmed"
          : "persistence_failure",
      ),
    );
  }
}

export class PostgresArtifacts implements ArtifactRepository {
  constructor(private readonly pool: Pool) {}

  async history(
    scope: Parameters<ArtifactRepository["find"]>[0],
    kind: Artifact["type"],
    beforeVersion = 2147483648,
  ) {
    return transaction(
      this.pool,
      async (client) => {
        const { rows } = await client.query<{ payload: unknown }>(
          `
        SELECT a.payload FROM handovr_m1.artifacts a JOIN handovr_m1.interviews i
          ON i.project_id = a.project_id AND i.id = a.interview_id
        WHERE a.project_id=$1 AND a.interview_id=$2 AND a.kind=$3 AND a.version < $4::bigint
          AND i.state->>'consentStatus' = 'granted' AND i.withdrawn_at IS NULL
        ORDER BY a.version DESC LIMIT 20`,
          [...scopeValues(scope), kind, beforeVersion],
        );
        return {
          ok: true,
          value: rows.map(({ payload }) => artifactSchema.parse(payload)),
        } as const;
      },
      databaseBudget(),
    ).catch(() => failure("persistence_failure"));
  }

  async find(scope: Parameters<ArtifactRepository["find"]>[0], id: string) {
    return transaction(
      this.pool,
      async (client) => {
        const {
          rows: [row],
        } = await client.query<{ payload: unknown }>(
          `SELECT a.payload FROM handovr_m1.artifacts a JOIN handovr_m1.interviews i
            ON i.project_id = a.project_id AND i.id = a.interview_id
          WHERE a.project_id = $1 AND a.interview_id = $2 AND a.id = $3
            AND i.state->>'consentStatus' = 'granted' AND i.withdrawn_at IS NULL`,
          [...scopeValues(scope), id],
        );
        return row
          ? ({ ok: true, value: artifactSchema.parse(row.payload) } as const)
          : failure("not_found");
      },
      databaseBudget(),
    ).catch(() => failure("persistence_failure"));
  }
}
