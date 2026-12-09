import {
  questionHistoryEntries,
  unknownAnswer,
  type DiscoveryControl,
  type DiscoveryQuestion,
  type DiscoveryTurnRequest,
} from "@handovr/discovery/runtime";
import type { VoiceTransaction } from "../voice/postgres.js";
import type { Session } from "../voice/store.js";
import { sessionValues } from "./records.js";

export async function saveQuestion(
  client: VoiceTransaction,
  session: Session,
  assistantTurnId: string,
  question: DiscoveryQuestion,
) {
  const inserted = await client.query(
    `INSERT INTO handovr_m1.questions (project_id, interview_id, assistant_turn_id, source_turn_id, objective_key, intent, attempt)
      SELECT a.project_id, a.interview_id, a.turn_id, recent.turn_id, $5,$6,$7
      FROM handovr_m1.turns a
      LEFT JOIN LATERAL (
        SELECT t.turn_id FROM handovr_m1.turns t WHERE t.project_id = a.project_id AND t.interview_id = a.interview_id
          AND t.session_sid = a.session_sid AND t.role = 'user' AND t.sequence < a.sequence ORDER BY t.sequence DESC LIMIT 1
      ) recent ON true
      WHERE a.project_id = $1 AND a.interview_id = $2 AND a.session_sid = $3 AND a.turn_id = $4
        AND ($8::text IS NULL OR $8 = recent.turn_id)`,
    [
      ...sessionValues(session),
      assistantTurnId,
      question.key,
      question.intent,
      question.attempt ?? null,
      question.sourceTurnId ?? null,
    ],
  );
  if (!inserted.rowCount) throw new Error("Question origin lost authority");
}

export async function markQuestionSubmitted(
  client: VoiceTransaction,
  session: Session,
  eventId: string,
  submittedAt: string,
) {
  await client.query(
    `UPDATE handovr_m1.questions q SET submitted_at = $5
      FROM handovr_m1.turns t WHERE t.project_id = $1 AND t.interview_id = $2 AND t.session_sid = $3
        AND t.event_id = $4 AND q.project_id = t.project_id AND q.interview_id = t.interview_id AND q.assistant_turn_id = t.turn_id
        AND q.submitted_at IS NULL`,
    [...sessionValues(session), eventId, submittedAt],
  );
}

export async function bindAnswer(
  client: VoiceTransaction,
  session: Session,
  input: { eventId: string; text: string },
  assistantEventId: string,
) {
  await client.query(
    `INSERT INTO handovr_m1.question_answers (project_id, interview_id, answer_id, question_id, delivery, interrupted, classification)
      SELECT answer.project_id, answer.interview_id, answer.turn_id, a.turn_id, a.delivery, a.interrupted_at IS NOT NULL,
        CASE WHEN a.delivery = 'pending' AND a.interrupted_at IS NULL THEN $6 END
      FROM handovr_m1.turns answer
      JOIN handovr_m1.turns a ON a.project_id = answer.project_id AND a.interview_id = answer.interview_id AND a.session_sid = answer.session_sid
      JOIN handovr_m1.questions q ON q.project_id = a.project_id AND q.interview_id = a.interview_id AND q.assistant_turn_id = a.turn_id
      WHERE answer.project_id = $1 AND answer.interview_id = $2 AND answer.session_sid = $3 AND answer.event_id = $4
        AND a.event_id = $5 AND a.sequence < answer.sequence AND a.recorded_at <= answer.recorded_at
        AND (a.delivery <> 'pending' OR q.submitted_at <= answer.recorded_at)
        AND NOT EXISTS (SELECT 1 FROM handovr_m1.turns intervening
          WHERE intervening.project_id = a.project_id AND intervening.interview_id = a.interview_id
            AND intervening.session_sid = a.session_sid AND intervening.sequence > a.sequence AND intervening.sequence < answer.sequence)
      ON CONFLICT DO NOTHING`,
    [
      ...sessionValues(session),
      input.eventId,
      assistantEventId,
      unknownAnswer(input.text) ? "unknown" : "answered",
    ],
  );
}

export async function readQuestionControl(
  client: VoiceTransaction,
  input: DiscoveryTurnRequest,
): Promise<
  Pick<
    DiscoveryControl,
    | "questionHistory"
    | "questionAttempts"
    | "precedingQuestion"
    | "recentExchanges"
  >
> {
  const { rows } = await client.query<{
    key: string;
    intent: DiscoveryQuestion["intent"];
    body: string;
    attempt: number | null;
    source_turn_id: string | null;
    answer_id: string | null;
    classification: DiscoveryQuestion["answer"] | null;
    delivery:
      | "generated"
      | "pending"
      | "partially_delivered"
      | "confirmed_delivered"
      | "failed";
    interrupted: boolean;
    event_id: string;
    issued: boolean;
  }>(
    `SELECT q.objective_key AS key, q.intent, a.body, q.attempt, q.source_turn_id, qa.answer_id, qa.classification,
      coalesce(qa.delivery, a.delivery) AS delivery, coalesce(qa.interrupted, a.interrupted_at IS NOT NULL) AS interrupted,
      a.event_id, (q.submitted_at IS NOT NULL AND a.delivery <> 'failed') AS issued
      FROM handovr_m1.questions q
      JOIN handovr_m1.turns a ON a.project_id = q.project_id AND a.interview_id = q.interview_id AND a.turn_id = q.assistant_turn_id
      JOIN handovr_m1.turns current ON current.project_id = a.project_id AND current.interview_id = a.interview_id
        AND current.session_sid = a.session_sid AND current.turn_id = $4
      LEFT JOIN handovr_m1.question_answers qa ON qa.project_id = q.project_id AND qa.interview_id = q.interview_id AND qa.question_id = q.assistant_turn_id
      WHERE a.project_id = $1 AND a.interview_id = $2 AND a.session_sid = $3 AND a.sequence < current.sequence
      ORDER BY a.sequence LIMIT 1024`,
    [input.projectId, input.interviewId, input.sessionId, input.turnId],
  );
  const attempts: DiscoveryQuestion[] = [];
  const exchanges: NonNullable<DiscoveryControl["recentExchanges"]>[number][] =
    [];
  for (const row of rows) {
    const question: DiscoveryQuestion = {
      key: row.key,
      intent: row.intent,
      speech: row.body,
      ...(row.attempt !== null && { attempt: row.attempt }),
      ...(row.source_turn_id && { sourceTurnId: row.source_turn_id }),
      ...(row.classification && { answer: row.classification }),
    };
    if (row.issued && !row.key.startsWith("opening:")) attempts.push(question);
    if (row.answer_id)
      exchanges.push({
        answerTurnId: row.answer_id,
        preceding: {
          question,
          delivery: row.delivery,
          interrupted: row.interrupted,
          assistantEventId: row.event_id,
        },
      });
  }
  return {
    questionAttempts: attempts,
    questionHistory: attempts.slice(-12).flatMap(questionHistoryEntries),
    recentExchanges: exchanges.slice(-12),
    precedingQuestion: exchanges.find(
      (exchange) => exchange.answerTurnId === input.turnId,
    )?.preceding,
  };
}
