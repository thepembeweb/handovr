import { createHash } from "node:crypto";
import {
  artifactProposalSchema,
  artifactSchema,
  artifactSynthesisSchema,
  type Artifact,
  type ArtifactProposal,
  type ArtifactSynthesis,
} from "@handovr/contracts";
import { validateArtifactAdmission } from "@handovr/discovery";
import {
  artifactLimits,
  artifactPromptVersion,
  sourceReadiness,
} from "./artifact-context.js";
import type { GenerationInput } from "./generation-jobs.js";

export const artifactKinds = [
  "knowledge_document",
  "business_rules",
  "process_workflow",
  "knowledge_graph",
  "knowledge_gap_report",
  "interview_summary",
] as const satisfies readonly Artifact["type"][];

type Element = {
  support: "direct" | "inferred" | "unknown";
  sourceClaimIds: string[];
};
type Failure =
  | "invalid_output"
  | "invalid_evidence"
  | "invalid_graph"
  | "unsafe_content"
  | "invalid_rule"
  | "context_limit"
  | "invalid_source";

class InvalidArtifact extends Error {
  constructor(readonly code: Failure) {
    super(code);
  }
}

const unsafeSyntax =
  /<\/?(?:script|iframe|object|embed|svg|math|style|form|img|a)\b|on(?:click|load|error)\s*=|(?:javascript|vbscript):|```|<\?php|\b(?:eval|exec|require)\s*\(|\b(?:DROP|CREATE|ALTER)\s+TABLE\b|\b(?:INSERT\s+INTO|DELETE\s+FROM)\b/i;
const directionalControls = /[\u202A-\u202E\u2066-\u2069]/u;

function safeText(text: string, max = 2000) {
  const hasControl = [...text].some((character) => {
    const code = character.codePointAt(0)!;
    return (
      code === 127 || (code < 32 && code !== 9 && code !== 10 && code !== 13)
    );
  });
  if (
    text.length > max ||
    hasControl ||
    directionalControls.test(text) ||
    unsafeSyntax.test(text)
  )
    throw new InvalidArtifact("unsafe_content");
}

function plainTextFields(value: unknown): void {
  if (typeof value === "string") safeText(value);
  else if (Array.isArray(value)) value.forEach(plainTextFields);
  else if (value && typeof value === "object")
    Object.values(value).forEach(plainTextFields);
}

export function artifactElements(content: ArtifactProposal): Element[] {
  switch (content.type) {
    case "knowledge_document":
    case "interview_summary":
      return content.sections;
    case "business_rules":
      return content.rules;
    case "knowledge_graph":
    case "process_workflow":
      return [...content.nodes, ...content.edges];
    case "knowledge_gap_report":
      return [];
  }
}

const normalized = (value: string) =>
  value.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
const numeric = (value: string) =>
  normalized(value).replace(/(?<=\d),(?=\d{3}\b)/g, "");
const quantityTokens = (text: string) =>
  (numeric(text).match(/-?\d+(?:\.\d+)?|[\p{L}]+|[%$€£]/gu) ?? []).map(
    (token) => token.replace(/s$/, ""),
  );

function supportsThreshold(statement: string, value: number, unit: string) {
  const words = " " + quantityTokens(statement).join(" ") + " ";
  const units = quantityTokens(unit).join(" ");
  return (
    Boolean(units) &&
    (words.includes(" " + value + " " + units + " ") ||
      words.includes(" " + units + " " + value + " "))
  );
}

const workflowWords = (label: string) =>
  new Set(normalized(label).match(/[\p{L}\p{N}]{3,}/gu) ?? []);
const orderingCue =
  /\b(?:before|after|then|followed by|once|next|prior to|first|subsequently)\b/i;

function supportsOrdering(text: string, from: string, to: string) {
  if (!orderingCue.test(text)) return false;
  const words = workflowWords(text);
  const left = workflowWords(from);
  const right = workflowWords(to);
  return (
    [...left].some((word) => !right.has(word) && words.has(word)) &&
    [...right].some((word) => !left.has(word) && words.has(word))
  );
}
const negative =
  /\b(?:never|must not|cannot|may not|do not|does not|did not|no longer|prohibited)\b/i;

function checkDomain(
  proposal: ArtifactProposal,
  claims: Map<string, GenerationInput["claims"][number]>,
) {
  if (proposal.type === "business_rules") {
    if (
      new Set(proposal.rules.map(({ id }) => id)).size !== proposal.rules.length
    )
      throw new InvalidArtifact("invalid_rule");
    for (const rule of proposal.rules) {
      if (
        [rule.conditions, rule.thresholds, rule.exceptions].some(
          (list) => list.length > 12,
        )
      )
        throw new InvalidArtifact("invalid_rule");
      const statements = rule.sourceClaimIds.map(
        (id) => claims.get(id)!.statement,
      );
      if (rule.support === "unknown" && rule.thresholds.length)
        throw new InvalidArtifact("invalid_rule");
      for (const { value, unit } of rule.thresholds) {
        if (
          !statements.some((statement) =>
            supportsThreshold(statement, value, unit),
          )
        )
          throw new InvalidArtifact("invalid_rule");
      }
      // A single explicitly negative source must not become a positive directive.
      if (
        statements.length === 1 &&
        negative.test(statements[0]!) &&
        !negative.test(
          [rule.obligation, ...rule.conditions, ...rule.exceptions].join(" "),
        )
      )
        throw new InvalidArtifact("invalid_rule");
    }
  }
  if (proposal.type === "process_workflow") {
    const nodes = new Map(proposal.nodes.map((node) => [node.id, node]));
    for (const edge of proposal.edges) {
      const from = nodes.get(edge.from)!;
      const to = nodes.get(edge.to)!;
      if (
        from.kind === "end" ||
        to.kind === "start" ||
        (from.kind === "decision" &&
          edge.support !== "unknown" &&
          !edge.condition?.trim()) ||
        (edge.support === "direct" &&
          (from.kind === "unknown" || to.kind === "unknown"))
      )
        throw new InvalidArtifact("invalid_graph");
      if (
        edge.support === "direct" &&
        from.kind !== "start" &&
        to.kind !== "end" &&
        !edge.sourceClaimIds.some((id) =>
          supportsOrdering(claims.get(id)!.statement, from.label, to.label),
        )
      )
        edge.support = "inferred";
    }
    if (
      proposal.unknownBranches.some(
        ({ nodeId }) => nodes.get(nodeId)?.kind !== "decision",
      )
    )
      throw new InvalidArtifact("invalid_graph");
  }
}

function canonicalizeGraph(graph: ArtifactSynthesis["graph"]) {
  // Merge only the same normalized label and kind with identical support.
  const nodes = new Map<string, (typeof graph.nodes)[number]>();
  const alias = new Map<string, string>();
  for (const node of [...graph.nodes].sort((a, b) =>
    a.id.localeCompare(b.id),
  )) {
    const key = JSON.stringify([
      node.kind,
      normalized(node.label),
      node.support,
      [...node.sourceClaimIds].sort(),
    ]);
    const canonical = nodes.get(key) ?? node;
    nodes.set(key, canonical);
    alias.set(node.id, canonical.id);
  }
  const edges = new Map<string, (typeof graph.edges)[number]>();
  for (const edge of [...graph.edges].sort((a, b) =>
    a.id.localeCompare(b.id),
  )) {
    const from = alias.get(edge.from)!;
    const to = alias.get(edge.to)!;
    if (edge.from !== edge.to && from === to)
      throw new InvalidArtifact("invalid_graph");
    const key = JSON.stringify([
      from,
      to,
      edge.relation,
      normalized(edge.label),
      edge.support,
      [...edge.sourceClaimIds].sort(),
    ]);
    if (!edges.has(key)) edges.set(key, { ...edge, from, to });
  }
  return { ...graph, nodes: [...nodes.values()], edges: [...edges.values()] };
}

export function emptyArtifactSynthesis(): ArtifactSynthesis {
  return {
    document: {
      type: "knowledge_document",
      sections: [
        {
          content: "The interview established no eligible factual claims.",
          support: "unknown",
          sourceClaimIds: [],
        },
      ],
    },
    rules: { type: "business_rules", rules: [] },
    workflow: {
      type: "process_workflow",
      nodes: [],
      edges: [],
      unknownBranches: [],
    },
    graph: { type: "knowledge_graph", nodes: [], edges: [] },
  };
}

export function prepareArtifactBatch(
  source: GenerationInput,
  raw: unknown,
  generatedAt: string,
  model?: string,
): { ok: true; value: Artifact[] } | { ok: false; code: Failure } {
  const parsed = artifactSynthesisSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, code: "invalid_output" };
  try {
    const synthesis = parsed.data;
    plainTextFields(synthesis);
    const claims = new Map(source.claims.map((claim) => [claim.id, claim]));
    const disputed = new Set(
      source.contradictions
        .filter(({ resolutionStatus }) => resolutionStatus === "open")
        .flatMap(({ claimIds }) => claimIds),
    );
    for (const proposal of Object.values(synthesis)) {
      if (!artifactProposalSchema.safeParse(proposal).success)
        throw new InvalidArtifact(
          proposal.type === "process_workflow" ||
          proposal.type === "knowledge_graph"
            ? "invalid_graph"
            : "invalid_output",
        );
      for (const item of artifactElements(proposal)) {
        if (
          item.sourceClaimIds.length > 24 ||
          item.sourceClaimIds.some((id) => !claims.has(id))
        )
          throw new InvalidArtifact("invalid_evidence");
        if (
          item.support === "direct" &&
          item.sourceClaimIds.some(
            (id) => disputed.has(id) || claims.get(id)?.uncertainty,
          )
        )
          item.support = "inferred";
      }
      checkDomain(proposal, claims);
    }
    const transcript = [...source.turns].sort(
      (a, b) => a.sequence - b.sequence,
    );
    if (
      transcript.some(
        (turn, index) =>
          turn.role !== "user" ||
          !turn.finalTranscript ||
          (index > 0 && transcript[index - 1]!.sequence >= turn.sequence),
      ) ||
      transcript.at(-1)?.sequence !== source.sourceSequence
    )
      throw new InvalidArtifact("invalid_source");

    const proposals = [
      synthesis.document,
      synthesis.rules,
      synthesis.workflow,
      canonicalizeGraph(synthesis.graph),
      {
        type: "knowledge_gap_report",
        gapIds: source.gaps.map(({ id }) => id),
        contradictionIds: source.contradictions.map(({ id }) => id),
        details: {
          gaps: source.gaps,
          contradictions: source.contradictions,
          historicalDependencies: source.historicalDependencies,
        },
      },
      {
        type: "interview_summary",
        sourceTurnIds: transcript.map(({ id }) => id),
        transcript,
        sections: [
          {
            support: "unknown",
            sourceClaimIds: [],
            content: "Verbatim eligible SME transcript follows.",
          },
        ],
      },
    ] as const;
    const result = proposals.map((content) => {
      const refs =
        content.type === "knowledge_gap_report"
          ? [
              ...source.gaps.flatMap(
                ({ relatedDependencies, resolutionDependencies }) => [
                  ...relatedDependencies,
                  ...resolutionDependencies,
                ],
              ),
              ...source.contradictions.flatMap(
                ({ competingDependencies }) => competingDependencies,
              ),
            ]
              .filter(({ eligibility }) => eligibility === "eligible")
              .map(({ claimId }) => claimId)
          : artifactElements(
              artifactProposalSchema.parse(
                content.type === "interview_summary"
                  ? {
                      type: content.type,
                      sections: content.sections,
                      sourceTurnIds: content.sourceTurnIds,
                    }
                  : content,
              ),
            ).flatMap(({ sourceClaimIds }) => sourceClaimIds);
      const claimEvidence = [...new Set(refs)].sort().map((id) => {
        const { revision, reviewStatus, sourceTurnIds } = claims.get(id)!;
        return {
          claimId: id,
          claimRevision: revision,
          reviewStatus,
          sourceTurnIds,
        };
      });
      const digest = createHash("sha256")
        .update(source.job.id + ":" + content.type)
        .digest("hex");
      const artifact = artifactSchema.parse({
        ...content,
        id: "artifact:" + digest,
        projectId: source.project.id,
        interviewId: source.interview.id,
        version: (source.artifactVersions[content.type] ?? 0) + 1,
        claimEvidence,
        claimDependencies: claimEvidence.map(({ claimId, claimRevision }) => ({
          claimId,
          claimRevision,
        })),
        reviewStatus: "draft",
        staleness: { stale: false },
        generation: {
          model:
            content.type === "interview_summary" ||
            content.type === "knowledge_gap_report"
              ? undefined
              : model,
          promptVersion:
            model &&
            content.type !== "interview_summary" &&
            content.type !== "knowledge_gap_report"
              ? artifactPromptVersion
              : undefined,
          generatedAt,
          source: {
            ...sourceReadiness(source),
            jobId: source.job.id,
            discoveryRevision: source.sourceRevision,
            reviewRevision: source.sourceReviewRevision,
            evidenceSequence: source.sourceSequence,
          },
        },
        createdAt: generatedAt,
        updatedAt: generatedAt,
      });
      if (
        Buffer.byteLength(JSON.stringify(artifact)) >
        artifactLimits.artifactBytes
      )
        throw new InvalidArtifact("context_limit");
      validateArtifactAdmission(artifact, source.claims, source);
      return artifact;
    });
    return { ok: true, value: result };
  } catch (error) {
    return {
      ok: false,
      code: error instanceof InvalidArtifact ? error.code : "invalid_source",
    };
  }
}

const markdownLiteral = (value: string) =>
  value
    .replace(
      /[^\p{L}\p{N}\p{M}\s]/gu,
      (symbol) => "&#" + symbol.codePointAt(0) + ";",
    )
    .replace(/\s+/g, " ")
    .trim();

export function renderKnowledgeMarkdown(
  artifact: Extract<Artifact, { type: "knowledge_document" }>,
) {
  return artifact.sections
    .map((section) => {
      const status =
        section.support === "direct"
          ? "Source statement"
          : section.support === "inferred"
            ? "Inferred or disputed"
            : "Unknown";
      return (
        "- **" +
        status +
        "** " +
        markdownLiteral(section.content) +
        (section.uncertainty
          ? " (" + markdownLiteral(section.uncertainty) + ")"
          : "") +
        (section.sourceClaimIds.length
          ? " [" + section.sourceClaimIds.map(markdownLiteral).join(", ") + "]"
          : "")
      );
    })
    .join("\n");
}

export function renderWorkflowMermaid(
  artifact: Extract<Artifact, { type: "process_workflow" }>,
) {
  const ids = new Map(artifact.nodes.map(({ id }, index) => [id, "n" + index]));
  const label = (value: string) =>
    value.replace(
      /[^\p{L}\p{N}\p{M} ]/gu,
      (symbol) => "#" + symbol.codePointAt(0) + ";",
    );
  return [
    "flowchart TD",
    ...artifact.nodes.map(
      ({ id, label: text, support }) =>
        "  " +
        ids.get(id) +
        '["' +
        label((support === "direct" ? "" : support + ": ") + text) +
        '"]',
    ),
    ...artifact.edges.map(
      ({ from, to, condition, support }) =>
        "  " +
        ids.get(from) +
        (support === "direct"
          ? condition
            ? " -->|" + label(condition) + "| "
            : " --> "
          : " -. " +
            label([support, condition].filter(Boolean).join(": ")) +
            " .-> ") +
        ids.get(to),
    ),
    ...artifact.unknownBranches.flatMap(({ nodeId, description }, index) => [
      "  b" + index + '["' + label("unknown: " + description) + '"]',
      "  " + ids.get(nodeId) + " -.-> b" + index,
    ]),
  ].join("\n");
}
