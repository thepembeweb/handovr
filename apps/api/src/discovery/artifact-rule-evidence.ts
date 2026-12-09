import type { ArtifactSynthesis } from "@handovr/contracts";

type Rule = ArtifactSynthesis["rules"]["rules"][number];

const normalize = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.]$/, "");

const leadingCondition =
  /^((?:for|if|when|during|after|while|under|unless|in case of)\b[^,]+),\s+(.+)$/i;
const subjectAndPredicate =
  /^(.+?)\s+((?:requires?|must|shall|may|should|cannot|can|needs?|expires?|is required|are required|is mandatory|are mandatory|is not required|are not required)\b.+)$/i;
const trailingException =
  /^(.+?)(?:,\s*|\s+)((?:except(?:\s+when|\s+for)?|unless)\b.+)$/i;

function sourceClauses(statement: string) {
  // Allow extraction of an explicitly named expiry case. A generic split at
  // conjunctions could detach a condition or exception from its obligation.
  const expiryCases =
    /^([^,;]+?\bapproval\s+expires\b[^,;]+)(?:;\s*|,\s+(?:but|whereas)\s+)([^,;]+?\bapproval\s+expires\b[^,;]+)$/i.exec(
      statement,
    );
  return expiryCases
    ? [statement, expiryCases[1]!, expiryCases[2]!]
    : [statement];
}

function matchesRuleText(rule: Rule, statement: string): boolean {
  let clause = normalize(statement);
  if (rule.exceptions.length) {
    const exception = trailingException.exec(clause);
    if (
      rule.exceptions.length !== 1 ||
      !exception ||
      normalize(rule.exceptions[0]!) !== exception[2]
    )
      return false;
    clause = exception[1]!;
  }
  if (!rule.conditions.length) return normalize(rule.obligation) === clause;
  const parts =
    leadingCondition.exec(clause) ?? subjectAndPredicate.exec(clause);
  return Boolean(
    parts &&
      rule.conditions.length === 1 &&
      normalize(rule.conditions[0]!) === parts[1] &&
      normalize(rule.obligation) === parts[2],
  );
}

const amount =
  /(?:\b(?:zar|usd|eur|gbp|r)|[$€£])\s*-?\d[\d,]*(?:\.\d+)?|-?\d[\d,]*(?:\.\d+)?(?:\s*(?:calendar days?|business days?|working days?|days?|hours?|minutes?|weeks?|months?|years?|percent(?:age)?|[%]))?/giu;
const unitName = (unit: string) => normalize(unit).replace(/s$/, "");

function matchesThreshold(rule: Rule, statement: string): boolean {
  if (!rule.thresholds.length) return true;
  // A bare threshold cannot select one amount from a multi-amount clause, or
  // silently change the unit. The full text retains the comparison and period.
  const amounts = [...statement.matchAll(amount)];
  if (rule.thresholds.length !== 1 || amounts.length !== 1) return false;
  const [threshold] = rule.thresholds;
  const number = /-?\d[\d,]*(?:\.\d+)?/.exec(amounts[0]![0]);
  if (!threshold || !number) return false;
  const unit = amounts[0]![0].replace(number[0], "").trim();
  return (
    Boolean(unit) &&
    Number(number[0].replaceAll(",", "")) === threshold.value &&
    unitName(unit) === unitName(threshold.unit)
  );
}

export function supportsMaterialRule(
  rule: Rule,
  statements: readonly string[],
): boolean {
  if (rule.support === "unknown" || statements.length !== 1) return false;
  // Preserve the source text, including its modal and comparisons. A model
  // may supply a faithful partition, or retain the whole source assertion.
  return sourceClauses(statements[0]!).some(
    (statement) =>
      matchesRuleText(rule, statement) && matchesThreshold(rule, statement),
  );
}
