import {
  deliveryStatusSchema,
  domainIdSchema,
  revisionSchema,
  timestampSchema,
} from "@handovr/contracts";
import {
  closureReasonSchema,
  discoveryCompletionAssessmentSchema,
  discoveryFailureSchema,
  questionIntentSchema,
  type DiscoveryOutcome,
} from "@handovr/discovery/runtime";
import { z } from "zod";
import type { VoiceTransaction } from "../voice/postgres.js";
import type { Session } from "../voice/store.js";
import { sessionValues } from "./records.js";

const questionSchema = z
  .object({
    intent: questionIntentSchema,
    objectiveKey: z.string().min(1).max(500),
    attempt: z.number().int().min(1).max(3).optional(),
    sourceTurnId: domainIdSchema.optional(),
  })
  .strict();

const closureSchema = z
  .object({
    reason: closureReasonSchema,
    completion: discoveryCompletionAssessmentSchema.optional(),
  })
  .strict();

const base = z.object({
  version: z.literal(1),
  discoveryRevision: revisionSchema,
  recordedAt: timestampSchema,
  speechPlanned: z.boolean(),
});
export const decisionSchema = z.discriminatedUnion("kind", [
  base
    .extend({ kind: z.literal("continue"), question: questionSchema })
    .strict(),
  base
    .extend({ kind: z.literal("clarify_intent"), question: questionSchema })
    .strict(),
  base
    .extend({ kind: z.literal("resume_discovery"), question: questionSchema })
    .strict(),
  base.extend({ kind: z.literal("close"), closure: closureSchema }).strict(),
  base
    .extend({
      kind: z.literal("failure"),
      reason: discoveryFailureSchema,
      terminal: z.boolean(),
      question: questionSchema.optional(),
      closure: closureSchema.optional(),
    })
    .strict(),
  base.extend({ kind: z.literal("cancelled") }).strict(),
]);

export type DurableDecision = z.infer<typeof decisionSchema>;
export type DecisionProgress = {
  decision: DurableDecision;
  assistant?: {
    turnId: string;
    delivery: z.infer<typeof deliveryStatusSchema>;
    interrupted: boolean;
  };
};

export function progressFromRow(row: {
  decision: unknown;
  assistant_turn_id: string | null;
  delivery: string | null;
  interrupted_at: Date | null;
}): DecisionProgress | undefined {
  if (!row.decision) return;
  return {
    decision: decisionSchema.parse(row.decision),
    ...(row.assistant_turn_id && {
      assistant: {
        turnId: row.assistant_turn_id,
        delivery: deliveryStatusSchema.parse(row.delivery),
        interrupted: !!row.interrupted_at,
      },
    }),
  };
}

export function canonicalDecision(
  outcome: Exclude<DiscoveryOutcome, { kind: "replay" }>,
  discoveryRevision: number,
  recordedAt: string,
) {
  const question =
    "question" in outcome && outcome.question
      ? {
          intent: outcome.question.intent,
          objectiveKey: outcome.question.key,
          attempt: outcome.question.attempt,
          sourceTurnId: outcome.question.sourceTurnId,
        }
      : undefined;
  const closure =
    outcome.kind === "close"
      ? { reason: outcome.reason, completion: outcome.completion }
      : outcome.kind === "failure" && outcome.close
        ? { reason: outcome.close, completion: outcome.completion }
        : undefined;
  return decisionSchema.parse({
    version: 1,
    kind: outcome.kind,
    discoveryRevision,
    recordedAt,
    speechPlanned:
      !!question ||
      (outcome.kind === "close" &&
        (!!outcome.speech || outcome.reason === "request_budget")) ||
      (outcome.kind === "failure" &&
        ![
          "authority_lost",
          "lifecycle_closed",
          "consent_required",
          "consent_withdrawn",
        ].includes(outcome.reason)),
    ...(question && { question }),
    ...(closure && { closure }),
    ...(outcome.kind === "failure" && {
      reason: outcome.reason,
      terminal: !question || !!outcome.close,
    }),
  });
}

export async function linkDecisionSpeech(
  client: VoiceTransaction,
  session: Session,
  operationKey: string,
  turnId: string,
) {
  const linked = await client.query(
    `UPDATE handovr_m1.discovery_operations o SET assistant_turn_id = $5
      FROM handovr_m1.turns source, handovr_m1.turns speech
      WHERE o.project_id = $1 AND o.interview_id = $2 AND o.session_sid = $3 AND o.operation_key = $4
        AND o.interview_revision = $6 AND o.decision->>'speechPlanned' = 'true' AND o.assistant_turn_id IS NULL
        AND source.project_id = o.project_id AND source.interview_id = o.interview_id AND source.turn_id = o.turn_id
        AND source.session_sid = o.session_sid AND source.event_id = o.operation_key
        AND speech.project_id = o.project_id AND speech.interview_id = o.interview_id AND speech.turn_id = $5
        AND speech.session_sid = source.session_sid AND speech.sequence > source.sequence
        AND NOT EXISTS (
          SELECT 1 FROM handovr_m1.turns t WHERE t.project_id = o.project_id AND t.interview_id = o.interview_id
            AND t.session_sid = o.session_sid AND t.role = 'user' AND t.sequence > source.sequence
        )`,
    [...sessionValues(session), operationKey, turnId, session.revision],
  );
  if (!linked.rowCount) throw new Error("Decision speech lost authority");
}
