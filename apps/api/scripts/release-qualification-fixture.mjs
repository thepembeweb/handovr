import { qualificationSlots } from "./release-qualification-approval.mjs";
import { randomUUID } from "node:crypto";
import {
  insertProject,
  initialDiscovery,
  saveKnowledge,
} from "../src/discovery/records.ts";
import { transaction } from "../src/voice/postgres.ts";
import {
  artifactFixtureRecords,
  fixtureTime,
} from "../tests/artifact-evaluation.ts";
import { localArtifactDatabase } from "./release-qualification-artifact.mjs";

export async function stageArtifactQualification(connectionString) {
  const { pool, database, endpointSha256 } =
    localArtifactDatabase(connectionString);
  try {
    await transaction(pool, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(6613002)");
      const existing = await client.query(
        "SELECT EXISTS (SELECT 1 FROM handovr_m1.projects) AS projects",
      );
      if (existing.rows[0]?.projects !== false)
        throw new Error("M2 staging requires an empty disposable database.");
      const { source, knowledge } = artifactFixtureRecords("complete-process");
      const { project, interview, job, turns } = source;
      const { participantId } = interview;
      const scope = { projectId: project.id, interviewId: interview.id };
      const keys = [project.id, interview.id];
      const session = "qualification-synthetic-session";
      const call = "qualification-synthetic-call";
      const closedAt = new Date(Date.parse(fixtureTime) + 120000).toISOString();

      await insertProject(client, {
        ...project,
        participants: [
          {
            id: participantId,
            displayName: "Synthetic participant",
            createdAt: fixtureTime,
          },
        ],
      });
      await client.query(
        `INSERT INTO handovr_m1.calls (sid, trace_id, step, closed, closed_at)
         VALUES ($1,$2,$3,true,$4)`,
        [call, randomUUID(), randomUUID(), closedAt],
      );
      await client.query(
        `INSERT INTO handovr_m1.interviews
         (project_id,id,participant_id,invitation_id,selector,verifier,expires_at,call_sid,session_sid,revision,state,live_until,discovery_enabled,review_revision)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true,$13)`,
        [
          ...keys,
          participantId,
          interview.invitation.id,
          Buffer.alloc(32, 1),
          Buffer.alloc(32, 2),
          fixtureTime,
          call,
          session,
          interview.revision,
          { ...interview, startedAt: fixtureTime },
          closedAt,
          source.sourceReviewRevision,
        ],
      );
      for (const turn of turns)
        await client.query(
          `INSERT INTO handovr_m1.turns (project_id,interview_id,session_sid,turn_id,event_id,sequence,role,body,recorded_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            ...keys,
            session,
            turn.id,
            "event:" + turn.id,
            turn.sequence,
            turn.role,
            turn.text,
            turn.timestamp,
          ],
        );
      await saveKnowledge(client, {
        ...knowledge,
        discovery: {
          ...initialDiscovery(scope, fixtureTime),
          revision: source.sourceRevision,
          coverageScore: source.historicalCoverage,
        },
      });
      await client.query(
        `INSERT INTO handovr_m1.discovery_completion
           (project_id,interview_id,source_revision,discovery_reason,assessment,termination_event,assessed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          ...keys,
          source.sourceRevision,
          source.discoveryReason,
          source.historicalCompletion,
          source.terminationEvent,
          source.assessedAt,
        ],
      );
      await client.query(
        `INSERT INTO handovr_m1.generation_jobs
         (project_id,interview_id,id,idempotency_key,source_revision,source_review_revision,source_sequence,available_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,clock_timestamp())`,
        [
          ...keys,
          job.id,
          qualificationSlots.m2.fixtureMarker,
          source.sourceRevision,
          source.sourceReviewRevision,
          source.sourceSequence,
        ],
      );
    });
    return {
      database,
      endpointSha256,
      fixtureMarker: qualificationSlots.m2.fixtureMarker,
      status: "staged",
      providerRequests: 0,
    };
  } finally {
    await pool.end();
  }
}
