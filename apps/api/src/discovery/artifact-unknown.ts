import type { ArtifactProposal, KnowledgeGap } from "@handovr/contracts";

export const noEligibleKnowledge =
  "The interview established no eligible factual claims.";
const unknownDocument = {
  purpose: "The process purpose has not been established.",
  trigger: "The trigger has not been established.",
  inputs: "Process inputs require clarification.",
  outputs: "Process outputs require clarification.",
  activities: "The order of these activities remains unknown.",
  actors: "The responsible roles have not been established.",
  decisions: "The decision outcome requires clarification.",
  rules: "The applicable rule has not been established.",
  exceptions: "The exception procedure requires clarification.",
  dependencies: "Process dependencies require clarification.",
  controls: "The applicable control has not been established.",
  ownership: "Ownership has not been established.",
} as const satisfies Record<KnowledgeGap["dimensionId"], string>;

const questionByDimension: Partial<
  Record<KnowledgeGap["dimensionId"], string>
> = {
  ownership: "Who owns this process?",
  activities: "What happens next?",
  decisions: "What is the decision outcome?",
};
const branchDescriptions = new Set([
  "Outcome is unknown.",
  "What happens next?",
  "The decision outcome requires clarification.",
]);
const unknownNodes = new Set([
  "Unknown activity",
  "Unknown decision outcome",
  "Unidentified responsible role",
]);

export function unknownDocumentOptions(
  unresolved: ReadonlySet<KnowledgeGap["dimensionId"]>,
  hasClaims: boolean,
): string[] {
  return [
    ...Array.from(unresolved).flatMap((dimension) => [
      unknownDocument[dimension],
      ...(questionByDimension[dimension]
        ? [questionByDimension[dimension]]
        : []),
    ]),
    ...(!hasClaims ? [noEligibleKnowledge] : []),
  ];
}

export function permitsUnknownContent(
  proposal: ArtifactProposal,
  unresolved: ReadonlySet<KnowledgeGap["dimensionId"]>,
  hasClaims: boolean,
): boolean {
  switch (proposal.type) {
    case "knowledge_document": {
      const permitted = new Set(unknownDocumentOptions(unresolved, hasClaims));
      return proposal.sections.every(
        ({ support, content, uncertainty }) =>
          support !== "unknown" ||
          (uncertainty === undefined && permitted.has(content)),
      );
    }
    case "process_workflow":
      return (
        proposal.nodes.every(
          ({ support, kind, label }) =>
            support !== "unknown" ||
            (kind === "start" && label === "Start") ||
            (kind === "end" && label === "End") ||
            (kind === "unknown" && unknownNodes.has(label)),
        ) &&
        proposal.edges.every(
          ({ support, condition }) =>
            support !== "unknown" || condition === undefined,
        ) &&
        proposal.unknownBranches.every(({ description }) =>
          branchDescriptions.has(description),
        )
      );
    case "knowledge_graph":
      return [...proposal.nodes, ...proposal.edges].every(
        ({ support }) => support !== "unknown",
      );
    default:
      return true;
  }
}
