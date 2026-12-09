import type { Pool } from "pg";
import {
  domainIdSchema,
  revisionSchema,
  userContextSchema,
} from "@handovr/contracts";
import type { OperationResult } from "@handovr/discovery";
import { z } from "zod";
import { transaction } from "../voice/postgres.js";
import { databaseBudget } from "./records.js";

const deletionSchema = z
  .object({
    projectId: domainIdSchema,
    expectedRevision: revisionSchema,
    actor: userContextSchema,
  })
  .strict()
  .refine(
    ({ projectId, actor }) =>
      actor.role === "knowledge_manager" &&
      actor.projectIds.includes(projectId),
  );

const scopedTables = [
  "artifact_claims",
  "artifacts",
  "generation_requirements",
  "generation_job_attempts",
  "generation_jobs",
  "claim_reviews",
  "contradiction_claims",
  "contradictions",
  "gap_claims",
  "gaps",
  "claim_evidence",
  "claims",
  "discovery_completion",
  "discovery_assessment_evidence",
  "discovery_states",
  "question_answers",
  "questions",
  "discovery_usage",
  "discovery_events",
  "discovery_operations",
  "turns",
  "interviews",
  "participants",
] as const;

export async function deleteProject(
  pool: Pool,
  request: z.input<typeof deletionSchema>,
): Promise<OperationResult<void>> {
  const parsed = deletionSchema.safeParse(request);
  if (!parsed.success) return { ok: false, code: "scope_mismatch" };
  const { projectId, expectedRevision } = parsed.data;
  const bind = [projectId];
  return transaction<OperationResult<void>>(
    pool,
    async (client) => {
      const {
        rows: [project],
      } = await client.query<{ revision: number | null }>(
        "SELECT revision FROM handovr_m1.projects WHERE id = $1 FOR UPDATE",
        bind,
      );
      if (!project) return { ok: false, code: "not_found" };
      if (project.revision !== expectedRevision)
        return { ok: false, code: "revision_conflict" };
      const calls = await client.query<{ sid: string; closed: boolean }>(
        `SELECT c.sid, c.closed FROM handovr_m1.calls c JOIN handovr_m1.interviews i ON i.call_sid = c.sid
        WHERE i.project_id = $1 ORDER BY c.sid FOR UPDATE OF c`,
        bind,
      );
      const interviews = await client.query<{ status: string }>(
        "SELECT state->>'status' AS status FROM handovr_m1.interviews WHERE project_id = $1 ORDER BY id FOR UPDATE",
        bind,
      );
      if (
        calls.rows.some((call) => !call.closed) ||
        interviews.rows.some(({ status }) =>
          ["connecting", "awaiting_consent", "active"].includes(status),
        )
      )
        return { ok: false, code: "invalid_state" };
      // Table names are a closed, dependency-ordered list. All data is project-scoped.
      for (const table of scopedTables)
        await client.query(
          "DELETE FROM handovr_m1." + table + " WHERE project_id = $1",
          bind,
        );
      await client.query(
        "DELETE FROM handovr_m1.calls WHERE sid = ANY($1::text[])",
        [calls.rows.map(({ sid }) => sid)],
      );
      await client.query("DELETE FROM handovr_m1.projects WHERE id = $1", bind);
      return { ok: true, value: undefined };
    },
    databaseBudget(),
  ).catch(() => ({ ok: false, code: "persistence_failure" }));
}
