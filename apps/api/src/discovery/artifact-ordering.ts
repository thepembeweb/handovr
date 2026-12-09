import type { KnowledgeClaim } from "@handovr/contracts";

export type OrderingEvidence =
  | "supported"
  | "opposite"
  | "disputed"
  | "unestablished";

const normalize = (text: string) =>
  text.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
const words = (text: string) =>
  " " + (normalize(text).match(/[\p{L}\p{N}]+/gu) ?? []).join(" ") + " ";
const containsActivity = (clause: string, label: string) =>
  words(clause).includes(words(label));

const conditionalPrefix =
  /^(?<condition>(?:for|if|when|during|unless|under|where)\b[^,]+),\s*/i;
const qualifyingLanguage =
  /\b(?:no|not|without|never|cannot|neither|nor|may|might|can|could|should|sometimes|usually|perhaps|unsure|unclear|uncertain|unconfirmed|unknown|whether|asked|independent(?:ly)?|parallel|either order|not sure|only if|if|unless|except|otherwise|only for)\b/i;
const patterns: ReadonlyArray<[RegExp, boolean]> = [
  [/^first\s+(.+?),?\s+then\s+(.+)$/i, false],
  [/^after\s+(.+?),\s*(?:perform\s+)?(.+)$/i, false],
  [
    /^(.+?)\s+(?:begins|starts|happens|occurs)\s+once\s+(.+?)\s+(?:is|are)\s+complete$/i,
    true,
  ],
  [/^(.+?)\s+(?:before|prior to|is followed by|,?\s+then)\s+(.+)$/i, false],
  [/^(.+?)\s+after\s+(.+)$/i, true],
];
const orderingMarker = /\b(?:before|after|then|followed by|prior to|once)\b/i;

function orderInStatement(
  statement: string,
  from: string,
  to: string,
  condition: string | undefined,
) {
  const text = normalize(statement.replace(/[.!?]+$/, ""));
  const prefix = conditionalPrefix.exec(text);
  const body = prefix ? text.slice(prefix[0].length) : text;
  const scope = prefix?.groups?.condition;
  // Match explicit scope as a whole. An unconditional statement may also
  // substantiate the ordering within an asserted, independently named branch.
  if (scope && (!condition || words(scope) !== words(condition))) return 0;
  if (
    qualifyingLanguage.test(body) ||
    /[!?;]|\.\s|\b(?:and|or)\s+then\b/.test(body)
  )
    return 0;
  for (const [pattern, reverse] of patterns) {
    const matched = pattern.exec(body);
    if (!matched) continue;
    const [left, right] = reverse
      ? [matched[2]!, matched[1]!]
      : [matched[1]!, matched[2]!];
    if (orderingMarker.test(left) || orderingMarker.test(right)) return 0;
    // Each activity must occupy its own clause. A shared word or an
    // incidental temporal cue supplies no direction.
    if (
      containsActivity(left, from) &&
      containsActivity(right, to) &&
      !containsActivity(left, to) &&
      !containsActivity(right, from)
    )
      return condition && !scope ? 0 : 1;
    if (
      containsActivity(left, to) &&
      containsActivity(right, from) &&
      !containsActivity(left, from) &&
      !containsActivity(right, to)
    )
      return -1;
  }
  return 0;
}

export function qualifyOrdering(
  claims: Iterable<KnowledgeClaim>,
  cited: readonly string[],
  from: string,
  to: string,
  condition?: string,
): OrderingEvidence {
  if (words(from) === words(to)) return "unestablished";
  let forward = false;
  let citedForward = false;
  let opposite = false;
  for (const claim of claims) {
    if (
      claim.uncertainty ||
      claim.reviewStatus === "rejected" ||
      claim.reviewStatus === "clarification_requested"
    )
      continue;
    const direction = orderInStatement(claim.statement, from, to, condition);
    if (direction === 1) {
      forward = true;
      if (cited.includes(claim.id)) citedForward = true;
    } else if (direction === -1) opposite = true;
  }
  if (opposite) return forward ? "disputed" : "opposite";
  return citedForward ? "supported" : "unestablished";
}
