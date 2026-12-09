import type { AnalyzeTurnResult } from "@handovr/contracts";

export const callerClosingSpeech = "Understood. Thank you for your time.";
export const callerClarification = "Would you like to end the interview here?";

const apostrophes = /[\u2018\u2019]/gu;

function normalize(text: string) {
  return text
    .normalize("NFKC")
    .replace(apostrophes, "'")
    .toLowerCase()
    .trim()
    .replace(/\s+/gu, " ");
}

// Single quotes within words are contractions. Quoted and reported directions
// belong to the described conversation, even if they contain a stop command.
const quote = /"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\p{L})'[^']*'(?!\p{L})/gu;
const reporting =
  /\b(?:says?|said|asks?|asked|tells?|told|reads?|wrote|writes?|quotes?|quoted|say|if)\b/u;

function clauses(text: string) {
  const sentences = normalize(text.replace(quote, " [quoted] ")).split(
    /[.!?;]+/u,
  );
  return sentences.flatMap((sentence) => {
    const parts = sentence.split(/\s*,?\s+\bbut\b\s+|,\s*/u);
    let insideReport = false;
    return parts.flatMap((part) => {
      const clause = part.trim();
      const excluded = insideReport;
      insideReport ||= reporting.test(clause);
      return !clause || excluded ? [] : [clause];
    });
  });
}

const direct =
  /^(?:(?:can|could|will|would) you )?(?:please )?(?:stop|end|finish|close|wrap up) (?:the|this|our) (?:interview|call|session|conversation)(?: (?:now|here|for today))?(?: please)?$/u;
const personal =
  /^(?:(?:i'd like|i would like|i want) to (?:stop|(?:end|finish|wrap up) (?:the|this|our) (?:interview|call|session|conversation))(?: (?:now|here|for today))?|i (?:don't|do not|no longer) want to (?:continue|answer (?:any )?more questions)(?: today)?|i (?:need|have) to (?:go|leave)(?: now)?|(?:can|could) we (?:stop|finish|end (?:the|this) (?:interview|call)|wrap (?:it|this) up)(?: (?:now|here|for today))?|let(?:'s| us) (?:stop|finish|wrap (?:it|this) up)(?: (?:now|here|for today))?|(?:i think )?that(?:'s| is) (?:enough|all)(?: for (?:now|today))?|i(?:'m| am) done(?: for (?:now|today))?)$/u;
const bare = /^(?:please )?stop(?: (?:now|here))?(?: please)?$/u;

// This intentionally covers conversational cues, while leaving their meaning
// to clarification or an exact, turn-bound model interpretation.
const departure =
  /^(?:i(?:'m| am) (?:out of time|(?:going to|ready to) (?:sign off|call it a day))|i(?:'d| would) rather (?:leave|call it a day|pick this up another time|continue another time)|(?:can|could|shall) we (?:call it a day|leave it (?:there|here)|pick this up another time))(?: now| please)?$/u;
const possible =
  /^(?:(?:should|are|do|can|could|must) (?:we|i) (?:be )?(?:done|finished|finish|stop|wrap up|keep going|need to continue|have to continue)(?: (?:now|here|for today))?|(?:is|would) that (?:enough|all)(?: (?:now|for today))?|i(?:'ve| have) (?:got )?(?:to get back to (?:work|the office)|(?:another|a) (?:meeting|call)(?: (?:now|starting soon))?|no more time)|(?:i think )?we(?:'re| are) (?:done|finished)(?: (?:now|here|for today))?)$/u;

export function assessCallerIntent(
  text: string,
  awaitingStopConfirmation = false,
): "stop" | "clarify" | "continue" {
  const parts = clauses(text);
  if (
    awaitingStopConfirmation &&
    /^(?:yes(?:,? please)?|please do|sure|that's right)[.!?]*$/u.test(
      normalize(text),
    )
  )
    return "stop";
  for (const part of parts) {
    if (
      direct.test(part) ||
      personal.test(part) ||
      (bare.test(part) &&
        (parts.length === 1 || /^[\s]*(?:thanks|thank you)[,.!]/iu.test(text)))
    )
      return "stop";
  }
  return parts.some((part) => possible.test(part) || departure.test(part))
    ? "clarify"
    : "continue";
}

export function applyCallerIntentProposal(
  current: { id: string; text: string },
  proposal: AnalyzeTurnResult["callerIntent"],
): "stop" | "clarify" | undefined {
  if (
    !proposal ||
    proposal.turnId !== current.id ||
    !current.text.includes(proposal.excerpt) ||
    assessCallerIntent(current.text) !== "clarify" ||
    assessCallerIntent(proposal.excerpt) !== "clarify" ||
    !clauses(current.text).includes(
      normalize(proposal.excerpt).replace(/[.!?;]+$/u, ""),
    )
  )
    return;
  // A question about whether to stop is a request for clarification. Indirect
  // first-person statements of departure can support a stop interpretation.
  if (
    proposal.intent === "stop" &&
    departure.test(normalize(proposal.excerpt).replace(/[.!?;]+$/u, ""))
  )
    return "stop";
  return "clarify";
}
