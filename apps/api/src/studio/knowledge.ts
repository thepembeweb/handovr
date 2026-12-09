import type { Pool } from "pg";
import { type z } from "zod";
import {
  artifactSchema,
  claimReviewAuditEventSchema,
  conversationTurnSchema,
  knowledgeClaimSchema,
  type Artifact,
  type studioPageSchema,
  type studioSequencePageSchema,
} from "@handovr/contracts";
import { databaseBudget, scopeValues } from "../discovery/records.js";
import { transaction, type VoiceTransaction } from "../voice/postgres.js";
import {
  withInterview,
  interviewScope,
  requireSource,
  scopedInterview,
  type StudioInterviewRow,
} from "./interviews.js";
import { idPage } from "./projects.js";
import { StudioError } from "./http.js";

const superseded = `EXISTS (SELECT 1 FROM handovr_m1.claims n
  WHERE n.project_id=c.project_id AND n.interview_id=c.interview_id AND n.supersedes_id=c.id)`;
type ClaimRow = { payload: unknown; superseded: boolean };
type TurnRow = {
  turn_id: string;
  sequence: number;
  role: string;
  body: string;
  recorded_at: Date;
  delivery: string | null;
  interrupted_at: Date | null;
};

function mapTurn(row: StudioInterviewRow, turn: TurnRow) {
  return conversationTurnSchema.parse({
    ...interviewScope(row),
    id: turn.turn_id,
    sequence: turn.sequence,
    role: turn.role,
    text: turn.body,
    timestamp: turn.recorded_at.toISOString(),
    finalTranscript: turn.role === "user",
    deliveryStatus: turn.delivery ?? undefined,
    interrupted: Boolean(turn.interrupted_at),
    interruptedAt: turn.interrupted_at?.toISOString(),
  });
}
function turnWindow(row: StudioInterviewRow) {
  return [
    ...scopeValues(interviewScope(row)),
    row.session_sid,
    row.state.startedAt ?? null,
    row.state.consentRecord?.consentedAt ?? null,
    row.live_until,
    row.closed_at,
  ];
}
const eligibleTurns = `SELECT turn_id,sequence,role,body,recorded_at,delivery,interrupted_at FROM handovr_m1.turns
  WHERE project_id=$1 AND interview_id=$2 AND session_sid=$3 AND recorded_at>=greatest($4::timestamptz,$5::timestamptz)
  AND recorded_at<least($6::timestamptz,$7::timestamptz)`;

export async function transcript(
  pool: Pool,
  userId: string,
  id: string,
  page: z.output<typeof studioSequencePageSchema>,
) {
  return withInterview(
    pool,
    userId,
    id,
    async (client, row) => {
      const { rows } = await client.query<TurnRow>(
        eligibleTurns + " AND sequence>$8 ORDER BY sequence LIMIT $9",
        [...turnWindow(row), page.after, page.limit + 1],
      );
      return {
        items: rows.slice(0, page.limit).map((turn) => mapTurn(row, turn)),
        after:
          rows.length > page.limit
            ? (rows[page.limit - 1]?.sequence ?? null)
            : null,
      };
    },
    true,
  );
}

export async function transcriptTurn(
  pool: Pool,
  userId: string,
  id: string,
  turnId: string,
) {
  return withInterview(
    pool,
    userId,
    id,
    async (client, row) => {
      const { rows } = await client.query<TurnRow>(
        eligibleTurns + " AND turn_id=$8",
        [...turnWindow(row), turnId],
      );
      const turn = rows[0];
      if (!turn) throw new StudioError("not_found");
      const claims = await client.query<{ payload: unknown }>(
        `SELECT c.payload FROM handovr_m1.claim_evidence e JOIN handovr_m1.claims c
       ON c.project_id=e.project_id AND c.interview_id=e.interview_id AND c.id=e.claim_id
       WHERE e.project_id=$1 AND e.interview_id=$2 AND e.turn_id=$3 ORDER BY c.id LIMIT 50`,
        [...scopeValues(interviewScope(row)), turnId],
      );
      return {
        turn: mapTurn(row, turn),
        claims: claims.rows.map((item) => item.payload),
      };
    },
    true,
  );
}
export async function claimPage(
  pool: Pool,
  userId: string,
  id: string,
  page: z.output<typeof studioPageSchema>,
) {
  return withInterview(
    pool,
    userId,
    id,
    async (client, row) => {
      const { rows } = await client.query<ClaimRow & { id: string }>(
        `SELECT c.id,c.payload,${superseded} AS superseded FROM handovr_m1.claims c
      WHERE c.project_id=$1 AND c.interview_id=$2 AND ($3::text IS NULL OR c.id>$3) ORDER BY c.id LIMIT $4`,
        [
          ...scopeValues(interviewScope(row)),
          page.after ?? null,
          page.limit + 1,
        ],
      );
      const list = idPage(rows, page.limit);
      return {
        ...list,
        items: list.items.map((item) => ({
          claim: item.payload,
          superseded: item.superseded,
        })),
      };
    },
    true,
  );
}

export async function evidence(
  pool: Pool,
  userId: string,
  id: string,
  revision?: number,
) {
  return transaction(
    pool,
    async (client) => {
      const { rows } = await client.query<
        ClaimRow & { project_id: string; interview_id: string }
      >(
        `SELECT c.project_id,c.interview_id,c.payload,${superseded} AS superseded
      FROM handovr_m1.claims c JOIN handovr_m1.projects p ON p.id=c.project_id
      WHERE c.id=$1 AND p.creator_id=$2 LIMIT 2`,
        [id, userId],
      );
      if (rows.length !== 1 || !rows[0]) throw new StudioError("not_found");
      const current = rows[0];
      const row = await scopedInterview(
        client,
        userId,
        current.interview_id,
        true,
      );
      if (row.project_id !== current.project_id)
        throw new StudioError("not_found");
      requireSource(row);
      const scope = scopeValues(interviewScope(row));
      // Re-read the claim after acquiring the interview lock to observe committed review.
      const latest = (
        await client.query<ClaimRow & { replacement_id: string | null }>(
          `SELECT c.payload,${superseded} AS superseded,
       (SELECT n.id FROM handovr_m1.claims n WHERE n.project_id=c.project_id AND n.interview_id=c.interview_id
         AND n.supersedes_id=c.id ORDER BY n.id LIMIT 1) AS replacement_id FROM handovr_m1.claims c
       WHERE project_id=$1 AND interview_id=$2 AND c.id=$3`,
          [...scope, id],
        )
      ).rows[0];
      if (!latest) throw new StudioError("not_found");
      const currentClaim = knowledgeClaimSchema.parse(latest.payload);
      const wanted = revision ?? currentClaim.revision;
      const historical = wanted !== currentClaim.revision;
      const review = await client.query<{
        previous_claim: unknown;
        audit: unknown;
        resulting_revision: number;
      }>(
        `SELECT previous_claim,audit,resulting_revision FROM handovr_m1.claim_reviews
       WHERE project_id=$1 AND interview_id=$2 AND claim_id=$3 AND resulting_revision IN ($4::bigint,$4::bigint+1)`,
        [...scope, id, wanted],
      );
      const previous = review.rows.find(
        (item) => item.resulting_revision === wanted + 1,
      );
      if (historical && !previous) throw new StudioError("not_found");
      const claim = historical
        ? knowledgeClaimSchema.parse(previous?.previous_claim)
        : currentClaim;
      if (claim.revision !== wanted || claim.id !== id)
        throw new StudioError("invalid_source");
      const source = await client.query<TurnRow>(
        eligibleTurns +
          " AND role='user' AND turn_id=ANY($8::text[]) ORDER BY sequence",
        [...turnWindow(row), claim.sourceTurnIds],
      );
      if (source.rows.length !== new Set(claim.sourceTurnIds).size)
        throw new StudioError("invalid_source");
      const audit = review.rows.find(
        (item) => item.resulting_revision === wanted,
      );
      return {
        claim,
        latest: {
          claim: currentClaim,
          superseded: latest.superseded,
          replacementId: latest.replacement_id ?? undefined,
        },
        audit: audit ? claimReviewAuditEventSchema.parse(audit.audit) : null,
        turns: source.rows.map((turn) => mapTurn(row, turn)),
      };
    },
    databaseBudget(),
  );
}

export async function discovery(
  pool: Pool,
  userId: string,
  id: string,
  page: z.output<typeof studioSequencePageSchema>,
) {
  return withInterview(
    pool,
    userId,
    id,
    async (client, row) => {
      const bind = scopeValues(interviewScope(row));
      const { rows } = await client.query<{
        state: unknown;
        completion: unknown;
        reason: string | null;
        eligible: number;
        open_gaps: number;
        critical_gaps: number;
        open_contradictions: number;
      }>(
        `SELECT
      (SELECT payload FROM handovr_m1.discovery_states WHERE project_id=$1 AND interview_id=$2) AS state,
      (SELECT assessment FROM handovr_m1.discovery_completion WHERE project_id=$1 AND interview_id=$2) AS completion,
      (SELECT discovery_reason FROM handovr_m1.discovery_completion WHERE project_id=$1 AND interview_id=$2) AS reason,
      (SELECT count(*)::int FROM handovr_m1.claims c WHERE project_id=$1 AND interview_id=$2
        AND payload->>'reviewStatus' NOT IN ('rejected','clarification_requested') AND NOT ${superseded}) AS eligible,
      (SELECT count(*)::int FROM handovr_m1.gaps WHERE project_id=$1 AND interview_id=$2 AND payload->>'status'='open') AS open_gaps,
      (SELECT count(*)::int FROM handovr_m1.gaps WHERE project_id=$1 AND interview_id=$2 AND payload->>'status'='open'
        AND payload->>'priority'='critical') AS critical_gaps,
      (SELECT count(*)::int FROM handovr_m1.contradictions WHERE project_id=$1 AND interview_id=$2 AND payload->>'resolutionStatus'='open') AS open_contradictions`,
        bind,
      );
      const data = rows[0];
      const gaps = await client.query<{ payload: unknown }>(
        `SELECT payload FROM handovr_m1.gaps WHERE project_id=$1 AND interview_id=$2
       ORDER BY (payload->>'status'='open') DESC, (payload->>'priority'='critical') DESC,id LIMIT $3 OFFSET $4`,
        [...bind, page.limit + 1, page.after],
      );
      const contradictions = await client.query<{ payload: unknown }>(
        `SELECT payload FROM handovr_m1.contradictions WHERE project_id=$1 AND interview_id=$2
       ORDER BY (payload->>'resolutionStatus'='open') DESC,id LIMIT $3 OFFSET $4`,
        [...bind, page.limit + 1, page.after],
      );
      return {
        state: data?.state ?? null,
        completion: data?.completion ?? null,
        closureReason: data?.reason ?? null,
        targetCoverage: 80,
        eligibleClaims: data?.eligible ?? 0,
        openGaps: data?.open_gaps ?? 0,
        criticalGaps: data?.critical_gaps ?? 0,
        openContradictions: data?.open_contradictions ?? 0,
        gaps: gaps.rows.slice(0, page.limit).map((item) => item.payload),
        contradictions: contradictions.rows
          .slice(0, page.limit)
          .map((item) => item.payload),
        after:
          Math.max(gaps.rows.length, contradictions.rows.length) > page.limit
            ? page.after + page.limit
            : null,
      };
    },
    true,
  );
}

export function artifactMetadata(artifact: Artifact) {
  const { id, type, version, createdAt, reviewStatus, generation } = artifact;
  return {
    id,
    type,
    version,
    createdAt,
    reviewStatus,
    limitations: generation.source?.limitations ?? [],
    discoveryRevision: generation.source?.discoveryRevision ?? null,
    reviewRevision: generation.source?.reviewRevision ?? null,
  };
}
export async function currentArtifacts(
  client: VoiceTransaction,
  row: StudioInterviewRow,
  job?: string,
) {
  const { rows } = await client.query<{ payload: unknown }>(
    `SELECT DISTINCT ON (kind) payload FROM handovr_m1.artifacts
     WHERE project_id=$1 AND interview_id=$2 AND ($3::text IS NULL OR job_id=$3) ORDER BY kind,version DESC`,
    [...scopeValues(interviewScope(row)), job ?? null],
  );
  return {
    items: rows.map(({ payload }) =>
      artifactMetadata(artifactSchema.parse(payload)),
    ),
    before: null,
  };
}
