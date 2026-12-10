import { createHash } from "node:crypto";
import {
  discoveryPromptVersion,
  type AnalysisContext,
} from "@handovr/discovery/runtime";
import { z } from "zod";

export const comparisonPromptSchema = z.enum(["control", "compact"]);
export const comparisonScenarioSchema = z.enum([
  "complete-process",
  "expense-approval",
]);

export const diagnosticComparisonSchema = z
  .object({
    prompt: comparisonPromptSchema,
    scenario: comparisonScenarioSchema,
    turn: z.literal(1),
  })
  .strict();
export type DiagnosticComparison = z.infer<typeof diagnosticComparisonSchema>;

export const comparisonFixtureRevision =
  "sha256:f5197638bc060f782b5663f65f48dce56f4cdd45d5468cc581c64b3a706865ed";
export const comparisonGoldRubric = "m2-discovery-fixtures-v1";

// Pin the serialized provider context as well as the source annotation file.
const contextDigests: Record<
  z.infer<typeof comparisonScenarioSchema>,
  string
> = {
  "complete-process":
    "cc17436f807ac274f9431d7696a32e1a3672e0ee6f41e84d4c54fc0755886c5f",
  "expense-approval":
    "960a1b346f4fbb7393c57fbe6f615b601981765352393d243cd9d7da87a1701f",
};
export function assertComparisonContext(
  context: AnalysisContext,
  comparison: DiagnosticComparison,
) {
  const digest = createHash("sha256")
    .update(JSON.stringify(context.data))
    .digest("hex");
  if (digest !== contextDigests[comparison.scenario])
    throw new Error("Comparison context does not match the approved fixture.");
}
export const compactPromptVersion =
  "business-process-analysis-v4-compact-candidate";
export const compactnessInstruction =
  "Use concise, source-faithful statements and compact JSON. Avoid redundant wording and narrative, and unnecessary whitespace. Preserve every consequential supported fact, business rule, condition, exception, quantity, unit, negation, uncertainty and reference, as well as exact required caller excerpts. Never omit information or abbreviate authoritative identifiers for brevity.";

export function diagnosticPromptVersion(comparison?: DiagnosticComparison) {
  return comparison?.prompt === "compact"
    ? compactPromptVersion
    : discoveryPromptVersion;
}

export function applyDiagnosticPrompt(
  productionBody: string,
  comparison?: DiagnosticComparison,
) {
  if (comparison?.prompt !== "compact") return productionBody;
  const body = JSON.parse(productionBody) as { instructions: string };
  body.instructions += "\n" + compactnessInstruction;
  return JSON.stringify(body);
}
