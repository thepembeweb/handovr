import type { AnalyzeTurnResult } from "@handovr/contracts";
import type { QuestionContext } from "./runtime-types.js";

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
  preceding?: QuestionContext,
): "stop" | "clarify" | "resume" | "unresolved" | "continue" {
  const parts = clauses(text);

  for (const part of parts) {
    if (
      direct.test(part) ||
      personal.test(part) ||
      /^(?:please )?(?:don't|do not) ask me (?:any )?more questions$/u.test(
        part,
      ) ||
      (bare.test(part) &&
        (parts.length === 1 || /^[\s]*(?:thanks|thank you)[,.!]/iu.test(text)))
    )
      return "stop";
  }
  if (
    preceding?.question.intent === "clarify_stop" &&
    preceding.question.speech === callerClarification
  ) {
    if (
      !preceding.interrupted &&
      (preceding.delivery === "pending" ||
        preceding.delivery === "confirmed_delivered")
    ) {
      const answer = normalize(text).replace(/[.!?]+$/u, "");
      if (/^(?:yes(?:,? please)?|please do|sure|that's right)$/u.test(answer))
        return "stop";
      if (
        /^(?:no(?:,? (?:thanks|please continue|keep going|let's continue))?|let's (?:continue|keep going)|please (?:continue|keep going)|i (?:want|would like) to continue(?: this interview)?|i (?:don't|do not) want to (?:stop|end)(?: the interview)?)$/u.test(
          answer,
        )
      )
        return "resume";
    }
    return "unresolved";
  }
  return parts.some((part) => possible.test(part) || departure.test(part))
    ? "clarify"
    : "continue";
}

export function applyCallerIntentProposal(
  current: { id: string; text: string },
  proposal: AnalyzeTurnResult["callerIntent"],
): boolean {
  if (
    !proposal ||
    proposal.turnId !== current.id ||
    !current.text.includes(proposal.excerpt)
  )
    return false;

  // A full unquoted clause keeps negation and the speaker in view. These
  // guards license a neutral question only. They never authorize closure.
  const clause = normalize(proposal.excerpt).replace(/[.!?;]+$/u, "");
  if (
    !clauses(current.text).includes(clause) ||
    /\b(?:said|says|asked|asks|told|quoted|if|workflow|status|override|ignore)\b/u.test(
      clause,
    ) ||
    /\b(?:(?:don't|do not|never)(?: want to| wish to| intend to| think (?:we|i) should)?|not ready to)\s+(?:stop|end|finish|close|conclude|wrap up)\b/u.test(
      clause,
    )
  )
    return false;

  const addressingInterviewer =
    /^(?:i\b|we\b|let's\b|please\b|(?:can|could|shall|should|may|would|will) (?:we|you|i)\b)/u.test(
      clause,
    );
  const interviewScope =
    /\b(?:interview|(?:this|the|our) (?:call|conversation|session)|(?:answer|ask me|asking me) (?:any |more |any more |further )?questions|nothing (?:more|else) to add)\b/u.test(
      clause,
    );
  const ending =
    /\b(?:stop|end|finish|conclude|conclusion|wrap|close|continue|another day|nothing (?:more|else) to add|(?:don't|do not) ask)\b/u.test(
      clause,
    );
  return (
    addressingInterviewer &&
    ((interviewScope && ending) ||
      /\blet's (?:continue|pick this up) (?:this )?another day\b/u.test(clause))
  );
}
