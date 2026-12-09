import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  conversationTurnSchema,
  discoveryStateSchema,
  knowledgeClaimSchema,
  knowledgeGapSchema,
  participantSchema,
  potentialContradictionSchema,
  projectCreationRequestSchema,
  projectSchema,
  userContextSchema,
  type DiscoveryState,
  type KnowledgeClaim,
  type Project,
  type TurnChanges,
} from "@handovr/contracts";
import {
  calculateCoverage,
  discoveryGapKey,
  type ParticipantRepository,
  type ProjectRepository,
} from "@handovr/discovery";
import { transaction, type VoiceTransaction } from "../voice/postgres.js";
import type { Session } from "../voice/store.js";
import type { VoiceDeadline } from "../voice/deadline.js";

export type Scope = { projectId: string; interviewId: string };

export function databaseBudget(
  signal?: AbortSignal,
  liveUntil?: number,
): VoiceDeadline {
  const duration =
    liveUntil === undefined ? 2500 : Math.min(2500, liveUntil - Date.now());
  return { at: performance.now() + duration, ...(signal && { signal }) };
}

export const scopeValues = ({ projectId, interviewId }: Scope) => [
  projectId,
  interviewId,
];

export async function readProject(client: VoiceTransaction, id: string) {
  const {
    rows: [row],
  } = await client.query<{
    name: string;
    creator_id: string;
    objective: unknown;
    status: string;
    created_at: Date;
    updated_at: Date;
    revision: number;
  }>(
    "SELECT name, creator_id, objective, status, created_at, updated_at, revision FROM handovr_m1.projects WHERE id = $1 AND creator_id IS NOT NULL",
    [id],
  );
  if (!row) return;
  const { rows } = await client.query<{
    id: string;
    display_name: string;
    created_at: Date;
  }>(
    "SELECT id, display_name, created_at FROM handovr_m1.participants WHERE project_id = $1 AND display_name IS NOT NULL ORDER BY id",
    [id],
  );
  return projectSchema.parse({
    id,
    name: row.name,
    objective: row.objective,
    discoveryProfileId: "business-process-v1",
    status: row.status,
    creatorId: row.creator_id,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    revision: row.revision,
    participants: rows.map((participant) => participantRecord(id, participant)),
  });
}

function participantRecord(
  projectId: string,
  row: { id: string; display_name: string; created_at: Date },
) {
  return participantSchema.parse({
    id: row.id,
    projectId,
    displayName: row.display_name,
    createdAt: row.created_at.toISOString(),
    role: "invited_sme",
    accountRequired: false,
  });
}

export async function insertProject(
  client: VoiceTransaction,
  project: Project,
) {
  await client.query(
    "INSERT INTO handovr_m1.users (id) VALUES ($1) ON CONFLICT DO NOTHING",
    [project.creatorId],
  );
  await client.query(
    `INSERT INTO handovr_m1.projects (id, name, creator_id, objective, status, created_at, updated_at, revision)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      project.id,
      project.name,
      project.creatorId,
      project.objective,
      project.status,
      project.createdAt,
      project.updatedAt,
      project.revision,
    ],
  );
  for (const participant of project.participants) {
    await client.query(
      "INSERT INTO handovr_m1.participants (project_id, id, display_name, created_at) VALUES ($1,$2,$3,$4)",
      [
        project.id,
        participant.id,
        participant.displayName,
        participant.createdAt,
      ],
    );
  }
}

export class PostgresProjects implements ProjectRepository {
  constructor(private readonly pool: Pool) {}

  async create(
    raw: Parameters<ProjectRepository["create"]>[0],
    actor: Parameters<ProjectRepository["create"]>[1],
  ) {
    const input = projectCreationRequestSchema.safeParse(raw);
    const creator = userContextSchema.safeParse(actor);
    if (!creator.success || creator.data.role !== "knowledge_manager")
      return { ok: false, code: "scope_mismatch" } as const;
    if (!input.success) return { ok: false, code: "invalid_state" } as const;
    const at = new Date().toISOString();
    const id = "project:" + randomUUID();
    const project = projectSchema.parse({
      id,
      name: input.data.name,
      objective: input.data.objective,
      creatorId: creator.data.userId,
      status: "active",
      discoveryProfileId: "business-process-v1",
      revision: 0,
      createdAt: at,
      updatedAt: at,
      participants: [
        {
          id: "participant:" + randomUUID(),
          projectId: id,
          displayName: input.data.participantDisplayName,
          role: "invited_sme",
          accountRequired: false,
          createdAt: at,
        },
      ],
    });
    await transaction(
      this.pool,
      (client) => insertProject(client, project),
      databaseBudget(),
    );
    return { ok: true, value: project } as const;
  }

  async findById(id: string) {
    const project = await transaction(
      this.pool,
      (client) => readProject(client, id),
      databaseBudget(),
    );
    return project
      ? ({ ok: true, value: project } as const)
      : ({ ok: false, code: "not_found" } as const);
  }
}

export class PostgresParticipants implements ParticipantRepository {
  constructor(private readonly pool: Pool) {}

  async find(projectId: string, participantId: string) {
    const {
      rows: [row],
    } = await transaction(
      this.pool,
      (client) =>
        client.query<{
          id: string;
          display_name: string;
          created_at: Date;
        }>(
          "SELECT id, display_name, created_at FROM handovr_m1.participants WHERE project_id = $1 AND id = $2 AND display_name IS NOT NULL",
          [projectId, participantId],
        ),
      databaseBudget(),
    );
    return row
      ? ({ ok: true, value: participantRecord(projectId, row) } as const)
      : ({ ok: false, code: "not_found" } as const);
  }
}

export async function readSmeTurns(
  client: VoiceTransaction,
  scope: Scope,
  timing: {
    sessionId: string;
    from: Date;
    until: Date | string;
    through: number;
  },
) {
  const { rows } = await client.query<{
    turn_id: string;
    body: string;
    sequence: number;
    recorded_at: Date;
  }>(
    `SELECT turn_id, body, sequence, recorded_at FROM handovr_m1.turns
      WHERE project_id = $1 AND interview_id = $2 AND session_sid = $3 AND role = 'user'
        AND recorded_at >= $4 AND recorded_at < $5 AND sequence <= $6
      ORDER BY sequence LIMIT 1025`,
    [
      ...scopeValues(scope),
      timing.sessionId,
      timing.from,
      timing.until,
      timing.through,
    ],
  );
  // The M1 transport caps the total frame count at 1024.
  if (rows.length > 1024) throw new Error("Exceeded the admitted turn limit");
  return rows.map((row) =>
    conversationTurnSchema.parse({
      ...scope,
      id: row.turn_id,
      sequence: row.sequence,
      text: row.body,
      timestamp: row.recorded_at.toISOString(),
      role: "user",
      finalTranscript: true,
    }),
  );
}

export async function readKnowledge(client: VoiceTransaction, scope: Scope) {
  const {
    rows: [row],
  } = await client.query<{
    discovery: unknown;
    claims: unknown[];
    gaps: unknown[];
    contradictions: unknown[];
  }>(
    `SELECT
    (SELECT payload FROM handovr_m1.discovery_states WHERE project_id = $1 AND interview_id = $2) AS discovery,
    ARRAY(SELECT payload FROM handovr_m1.claims WHERE project_id = $1 AND interview_id = $2 ORDER BY id) AS claims,
    ARRAY(SELECT payload FROM handovr_m1.gaps WHERE project_id = $1 AND interview_id = $2 ORDER BY id) AS gaps,
    ARRAY(SELECT payload FROM handovr_m1.contradictions WHERE project_id = $1 AND interview_id = $2 ORDER BY id) AS contradictions`,
    scopeValues(scope),
  );
  if (!row) throw new Error("Scoped knowledge read failed");
  return {
    discovery: row.discovery
      ? discoveryStateSchema.parse(row.discovery)
      : undefined,
    claims: row.claims.map((item) => knowledgeClaimSchema.parse(item)),
    gaps: row.gaps.map((item) => knowledgeGapSchema.parse(item)),
    contradictions: row.contradictions.map((item) =>
      potentialContradictionSchema.parse(item),
    ),
  };
}

export function initialDiscovery(
  scope: Scope,
  startedAt: string,
): DiscoveryState {
  const discovery = discoveryStateSchema.parse({
    ...scope,
    profileId: "business-process-v1",
    profileVersion: "1",
    revision: 0,
    updatedAt: startedAt,
    assessments: [],
  });
  return { ...discovery, coverageScore: calculateCoverage(discovery, []) };
}

export async function insertClaim(
  client: VoiceTransaction,
  claim: KnowledgeClaim,
) {
  const scope = scopeValues(claim);
  await client.query(
    `INSERT INTO handovr_m1.claims (project_id, interview_id, id, revision, supersedes_id, payload)
      VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      ...scope,
      claim.id,
      claim.revision,
      claim.supersedesClaimId ?? null,
      claim,
    ],
  );
  await client.query(
    `INSERT INTO handovr_m1.claim_evidence (project_id, interview_id, claim_id, turn_id)
      SELECT $1,$2,$3,unnest($4::text[])`,
    [...scope, claim.id, claim.sourceTurnIds],
  );
}

export async function saveKnowledge(
  client: VoiceTransaction,
  changes: TurnChanges,
) {
  const scope = scopeValues(changes.discovery);
  for (const claim of changes.claims) await insertClaim(client, claim);
  for (const gap of changes.gaps) {
    const written = await client.query(
      `INSERT INTO handovr_m1.gaps AS existing (project_id, interview_id, id, revision, objective_key, payload)
        VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (project_id, interview_id, id) DO UPDATE SET revision = EXCLUDED.revision, payload = EXCLUDED.payload
        WHERE existing.revision + 1 = EXCLUDED.revision`,
      [
        ...scope,
        gap.id,
        gap.revision,
        createHash("sha256")
          .update(discoveryGapKey(gap.dimensionId, gap.description))
          .digest("hex"),
        gap,
      ],
    );
    if (!written.rowCount) throw new Error("Gap revision conflict");
    await client.query(
      "DELETE FROM handovr_m1.gap_claims WHERE project_id = $1 AND interview_id = $2 AND gap_id = $3",
      [...scope, gap.id],
    );
    await client.query(
      `INSERT INTO handovr_m1.gap_claims (project_id, interview_id, gap_id, claim_id, relationship)
        SELECT $1,$2,$3,unnest($4::text[]),'related' UNION ALL
        SELECT $1,$2,$3,unnest($5::text[]),'resolving'`,
      [...scope, gap.id, gap.relatedClaimIds, gap.resolvingClaimIds],
    );
  }
  for (const item of changes.contradictions) {
    const normalized = [...item.claimIds].sort();
    await client.query(
      `INSERT INTO handovr_m1.contradictions (project_id, interview_id, id, claim_set_hash, payload) VALUES ($1,$2,$3,$4,$5)`,
      [
        ...scope,
        item.id,
        createHash("sha256").update(JSON.stringify(normalized)).digest("hex"),
        item,
      ],
    );
    await client.query(
      `INSERT INTO handovr_m1.contradiction_claims (project_id, interview_id, contradiction_id, claim_id)
        SELECT $1,$2,$3,unnest($4::text[])`,
      [...scope, item.id, normalized],
    );
  }
  const updated = await client.query(
    `INSERT INTO handovr_m1.discovery_states AS existing (project_id, interview_id, revision, payload)
      VALUES ($1,$2,$3,$4) ON CONFLICT (project_id, interview_id) DO UPDATE
      SET revision = EXCLUDED.revision, payload = EXCLUDED.payload WHERE existing.revision + 1 = EXCLUDED.revision`,
    [...scope, changes.discovery.revision, changes.discovery],
  );
  if (!updated.rowCount) throw new Error("Discovery revision conflict");
  await client.query(
    "DELETE FROM handovr_m1.discovery_assessment_evidence WHERE project_id = $1 AND interview_id = $2",
    scope,
  );
  const links = changes.discovery.assessments.flatMap((assessment) =>
    assessment.evidenceTurnIds.map((turnId) => ({
      dimension: assessment.dimensionId,
      turn_id: turnId,
    })),
  );
  await client.query(
    `INSERT INTO handovr_m1.discovery_assessment_evidence (project_id, interview_id, dimension, turn_id)
      SELECT $1,$2,link.dimension,link.turn_id
      FROM jsonb_to_recordset($3::jsonb) AS link(dimension text, turn_id text)`,
    [...scope, JSON.stringify(links)],
  );
}

export function sessionValues(session: Session) {
  return [...scopeValues(session), session.sessionSid];
}
