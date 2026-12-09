import type { AnalyzeTurnResult } from "@handovr/contracts";
import type { AnalysisContext } from "./analysis-context.js";

type Answer = AnalysisContext["data"]["currentTurn"];

function normalize(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/u, "");
}

function dependsOnQuestion(text: string): boolean {
  const answer = normalize(text);
  const acknowledgment =
    /^(?:yes|no|correct|right|sure|exactly|absolutely|definitely|of course)\b[,.\s]*(.*)$/u.exec(
      answer,
    );
  const content = acknowledgment ? (acknowledgment[1] ?? "") : answer;
  const words = content.match(/[\p{L}\p{N}]+/gu) ?? [];
  return (
    words.length <= 2 ||
    (acknowledgment !== null && words.length < 4) ||
    /^(?:it depends|the (?:first|second|third|last) one|always|never|sometimes|only (?:on|for|when|if|after|before)|they|it|that|not)\b/u.test(
      content,
    ) ||
    (/^(?:before|after|because)\b/u.test(content) &&
      !/[,;]\s*\p{L}+(?:\s+\p{L}+){2}/u.test(content)) ||
    /^(?:(?:the|our) )?\p{L}+(?: \p{L}+)? (?:team|department|unit|office)$/u.test(
      content,
    ) ||
    /^(?:\d+(?:[.,]\d+)?|[a-z]+(?:-[a-z]+)?)(?: (?:calendar|business|working))? (?:hours?|days?|weeks?|months?|years?)$/u.test(
      content,
    ) ||
    (acknowledgment !== null &&
      /\b(?:do|does|did|is|are)\s+(?:always|never|every time|usually|sometimes)$/u.test(
        content,
      ))
  );
}

export function qualifyAnswer(answer: Answer) {
  if (!dependsOnQuestion(answer.text)) return "self_contained";
  const question = answer.precedingQuestion;
  if (!question || question.interrupted || question.intent === "clarify_stop")
    return "uncertain";
  const isPolarityReply =
    /^(?:yes|no|correct|right|sure|exactly|absolutely|definitely|of course)\b/u.test(
      normalize(answer.text),
    );
  if (
    isPolarityReply &&
    !/^(?:is|are|was|were|do|does|did|can|could|will|would|should|must|has|have|had)\b/u.test(
      normalize(question.text),
    )
  )
    return "uncertain";
  if (question.delivery === "confirmed_delivered") return "associated";
  if (question.delivery === "pending") return "pending_fragment";
  return "uncertain";
}

export function qualifiesPendingEntity(
  answer: Answer,
  proposal: AnalyzeTurnResult,
) {
  const [claim] = proposal.newClaims;
  // A verbatim label can name a tool without asserting how it is used.
  return (
    answer.precedingQuestion?.targetKey === "dimension:dependencies" &&
    claim?.type === "entity" &&
    normalize(claim.statement) === normalize(answer.text) &&
    proposal.newClaims.length === 1 &&
    !proposal.confirmedClaimIds.length &&
    !proposal.newGaps.length &&
    !proposal.resolvedGaps.length &&
    !proposal.potentialContradictions.length &&
    !proposal.coverageUpdates.length
  );
}
