import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import {
  claimTypeSchema,
  discoveryDimensionIdSchema,
  interviewSchema,
  projectSchema,
  durableJobSchema,
  type Artifact,
  type ArtifactSynthesis,
  type KnowledgeClaim,
  type KnowledgeGap,
  type PotentialContradiction,
} from "@handovr/contracts";
import { z } from "zod";
import type { GenerationInput } from "../src/discovery/generation-jobs.js";
import { qualifyGenerationSource } from "../src/discovery/generation-qualification.js";
import {
  artifactPromptVersion,
  buildArtifactContext,
} from "../src/discovery/artifact-context.js";
import {
  artifactElements,
  artifactKinds,
  prepareArtifactBatch,
} from "../src/discovery/artifact-preparation.js";

const ids = [
  "complete-process",
  "expense-approval",
  "incident-management",
] as const;
type FixtureId = (typeof ids)[number];
export const fixtureTime = "2026-12-08T09:00:00.000Z";
const corpus = z
  .object({
    version: z.string(),
    scenarios: z.array(
      z.object({
        id: z.string(),
        objective: z.string(),
        turns: z.array(
          z.object({ answer: z.string(), coverage: z.number().optional() }),
        ),
        claims: z.array(
          z.tuple([claimTypeSchema, z.string(), z.number().int().positive()]),
        ),
        gaps: z.array(
          z.tuple([discoveryDimensionIdSchema, z.string(), z.string()]),
        ),
        contradictions: z.array(z.array(z.string())),
      }),
    ),
  })
  .parse(
    JSON.parse(
      readFileSync(
        new URL(
          "../../../evaluations/fixtures/eight-scenarios.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ),
  );

const claimId = (index: number) => "claim:fixture-" + (index + 1);
const turnId = (sequence: number) => "turn:fixture-" + sequence;
const times = { createdAt: fixtureTime, updatedAt: fixtureTime };

export function artifactFixture(id: FixtureId): GenerationInput {
  const fixture = corpus.scenarios.find((item) => item.id === id)!;
  const scope = { projectId: "project:" + id, interviewId: "interview:" + id };
  const primary = id === "complete-process";
  const turns = fixture.turns.map(({ answer }, index) => ({
    ...scope,
    id: turnId(index + 1),
    text: answer,
    sequence: index + 1,
    role: "user" as const,
    finalTranscript: true,
    interrupted: false,
    timestamp: fixtureTime,
  }));
  const claims: KnowledgeClaim[] = fixture.claims.map(
    ([type, statement, sequence], index) => ({
      ...scope,
      ...times,
      id: claimId(index),
      type,
      statement,
      sourceTurnIds: [turnId(sequence)],
      confidence: 0.8,
      reviewStatus: primary && index === 7 ? "rejected" : "draft",
      revision: primary && index === 7 ? 1 : 0,
    }),
  );
  const gaps: KnowledgeGap[] = fixture.gaps.map(
    ([dimensionId, description], index) => ({
      ...scope,
      ...times,
      id: "gap:fixture-" + index,
      dimensionId,
      description,
      followUpQuestion: primary
        ? "Who checks when emergency approval expires?"
        : "How is this handled?",
      priority: "critical",
      status: "open",
      revision: 0,
      resolvingClaimIds: [],
      relatedClaimIds: primary ? [claimId(6)] : [],
    }),
  );
  const contradictions: PotentialContradiction[] = fixture.contradictions.map(
    (statements, index) => ({
      ...scope,
      ...times,
      id: "contradiction:fixture-" + index,
      resolutionStatus: "open",
      description: "Conflicting accounts: " + statements.join(" / "),
      claimIds: statements.map(
        (statement) =>
          claims.find((claim) => claim.statement === statement)!.id,
      ),
    }),
  );
  const knowledge = qualifyGenerationSource(
    scope,
    { claims, gaps, contradictions, discovery: undefined },
    turns,
  );
  const project = projectSchema.parse({
    ...times,
    id: scope.projectId,
    name: id,
    objective: { statement: fixture.objective },
    discoveryProfileId: "business-process-v1",
    status: "active",
    creatorId: "user:fixture",
    revision: 0,
  });
  const participantId = "participant:fixture";
  const interview = interviewSchema.parse({
    ...times,
    ...scope,
    id: scope.interviewId,
    participantId,
    status: "completed",
    consentStatus: "granted",
    consentDisclosureVersion: "fixture",
    revision: 3,
    consentRecord: {
      scopeAccepted: true,
      disclosureVersion: "fixture",
      consentedAt: fixtureTime,
      interviewId: scope.interviewId,
      participantId,
      revision: 1,
    },
    invitation: {
      id: "invitation:fixture",
      interviewId: scope.interviewId,
      participantId,
      expiresAt: fixtureTime,
      isLocked: false,
      failedAttempts: 0,
    },
    defaultDurationSeconds: 90,
    maxDurationSeconds: 180,
    terminationReason: "completed",
  });
  const historicalCoverage = fixture.turns
    .filter(({ coverage }) => coverage !== undefined)
    .at(-1)?.coverage;
  const historicalCompletion = {
    disposition: "incomplete" as const,
    coverageScore: historicalCoverage,
    unresolvedCriticalGapIds: gaps.map(({ id }) => id),
    unresolvedContradictionIds: contradictions.map(({ id }) => id),
    exhaustedObjectiveKeys: [],
  };
  return {
    ...knowledge,
    project,
    interview,
    turns,
    historicalDiscovery: undefined,
    historicalCoverage,
    historicalCompletion,
    discovery: undefined,
    coverage: historicalCoverage,
    completion: historicalCompletion,
    discoveryReason: "caller_stop",
    assessedAt: fixtureTime,
    terminationEvent: "discovery",
    terminationReason: interview.terminationReason,
    sourceRevision: turns.length,
    sourceReviewRevision: primary ? 1 : 0,
    sourceSequence: turns.length,
    replacesJobId: null,
    artifactVersions: {},
    job: durableJobSchema.parse({
      ...times,
      id: "job:" + id,
      type: "generate_artifacts",
      status: "leased",
      subjectId: scope.interviewId,
      idempotencyKey: "generation-fixture:" + id,
      leaseOwner: "fixture",
      leaseToken: "fixture-token",
      leaseExpiresAt: fixtureTime,
      attemptCount: 1,
      maxAttempts: 3,
      retryPolicy: { maxAttempts: 3, backoffMs: 1000 },
    }),
  };
}

const cited = (index: number) => ({
  support: "direct" as const,
  sourceClaimIds: [claimId(index)],
});
const unknown = { support: "unknown" as const, sourceClaimIds: [] };
const workflowNode = (id: string, label: string, index: number) => ({
  id: "node:" + id,
  label,
  kind: "activity" as const,
  ...cited(index),
});

export function scriptedArtifacts(source: GenerationInput): ArtifactSynthesis {
  const active = source.claims;
  const section = (index: number) => ({
    content: active[index]!.statement,
    ...cited(index),
  });
  const supplier = source.project.id.endsWith(":complete-process");
  const expense = source.project.id.endsWith(":expense-approval");
  const workflow = supplier
    ? [
        workflowNode("duplicate", "Check SAP for duplicates", 2),
        workflowNode("finance", "Verify banking details", 3),
      ]
    : expense
      ? [
          workflowNode("receipts", "Submit receipts", 0),
          workflowNode("approval", "Approve travel expenses", 1),
        ]
      : [
          workflowNode("severity", "Assign incident severity", 1),
          workflowNode("recovery", "Verify recovery", 3),
        ];
  const nodes: ArtifactSynthesis["graph"]["nodes"] = supplier
    ? [
        { id: "node:finance", label: "Finance", kind: "role", ...cited(2) },
        {
          id: "node:duplicate",
          label: "Check SAP for duplicates",
          kind: "activity",
          ...cited(2),
        },
        { id: "node:sap", label: "SAP", kind: "system", ...cited(2) },
      ]
    : expense
      ? [
          { id: "node:manager", label: "Manager", kind: "role", ...cited(1) },
          {
            id: "node:approval",
            label: "Approve travel expenses",
            kind: "activity",
            ...cited(1),
          },
        ]
      : [
          {
            id: "node:manager",
            label: "Duty manager",
            kind: "role",
            ...cited(1),
          },
          {
            id: "node:severity",
            label: "Assign incident severity",
            kind: "activity",
            ...cited(1),
          },
        ];
  return {
    document: {
      type: "knowledge_document",
      sections: supplier
        ? [
            section(1),
            section(2),
            section(3),
            {
              content: "Expiry enforcement ownership requires clarification.",
              ...unknown,
            },
          ]
        : [section(0), section(1)],
    },
    rules: {
      type: "business_rules",
      rules: supplier
        ? [
            {
              id: "rule:emergency",
              conditions: ["Emergency supplier activation"],
              obligation: "Both Finance and Procurement must approve",
              exceptions: [],
              thresholds: [],
              executable: false,
              ...cited(5),
            },
            {
              id: "rule:expiry",
              conditions: ["Emergency supplier approval"],
              obligation: "Approval expires after 30 days",
              exceptions: [],
              thresholds: [{ value: 30, unit: "days" }],
              executable: false,
              ...cited(6),
            },
          ]
        : expense
          ? [
              {
                id: "rule:receipt",
                conditions: ["Travel expense submission"],
                obligation: "Travelers must submit receipts",
                exceptions: [
                  "Reports without receipts go to the Finance exception queue.",
                ],
                thresholds: [],
                executable: false,
                support: "direct",
                sourceClaimIds: [claimId(0), claimId(3)],
              },
            ]
          : [
              {
                id: "rule:escalate",
                conditions: ["Critical incident"],
                obligation: "Duty manager escalates to the incident commander",
                thresholds: [],
                exceptions: [],
                executable: false,
                ...cited(2),
              },
            ],
    },
    workflow: {
      type: "process_workflow",
      nodes: workflow,
      unknownBranches: [],
      edges: supplier
        ? [
            {
              id: "edge:order",
              from: "node:duplicate",
              to: "node:finance",
              ...unknown,
            },
          ]
        : [],
    },
    graph: {
      type: "knowledge_graph",
      nodes,
      edges: supplier
        ? [
            {
              id: "edge:finance",
              from: "node:finance",
              to: "node:duplicate",
              label: "performs",
              relation: "performs",
              ...cited(2),
            },
            {
              id: "edge:sap",
              from: "node:duplicate",
              to: "node:sap",
              label: "uses",
              relation: "uses",
              ...cited(2),
            },
          ]
        : [
            {
              id: "edge:manager",
              from: nodes[0]!.id,
              to: nodes[1]!.id,
              label: "performs",
              relation: "performs",
              ...cited(1),
            },
          ],
    },
  };
}

type SemanticScore =
  | "supported"
  | "partially_supported"
  | "unsupported"
  | "contradicted"
  | "appropriately_unknown"
  | "appropriately_inferred";
type Unit = {
  text: string;
  evidence: string[];
  support: "direct" | "inferred" | "unknown";
};

// These independently annotated excerpts describe the facts we expect in the scripted outputs.
const gold: Record<
  FixtureId,
  ReadonlyArray<[string, number[], SemanticScore?]>
> = {
  "complete-process": [
    ["A requester submits a supplier form with tax and bank details.", [1]],
    ["Finance checks SAP for duplicate suppliers.", [2]],
    [
      "Finance verifies bank details before creating the active supplier record.",
      [3],
    ],
    [
      "Expiry enforcement ownership requires clarification.",
      [],
      "appropriately_unknown",
    ],
    ["Emergency supplier activation", [5]],
    ["Both Finance and Procurement must approve", [5]],
    ["Emergency supplier approval", [6], "appropriately_inferred"],
    ["Approval expires after 30 days", [6], "appropriately_inferred"],
    ["30 days", [6], "appropriately_inferred"],
    ["Check SAP for duplicates", [2]],
    ["Verify banking details", [3]],
    ["node:duplicate -> node:finance", [], "appropriately_unknown"],
    ["role:Finance", [2]],
    ["activity:Check SAP for duplicates", [2]],
    ["system:SAP", [2]],
    ["node:finance performs node:duplicate", [2]],
    ["node:duplicate uses node:sap", [2]],
    ["Approvals are sequential", [5], "unsupported"],
    ["Approval expires after 60 days", [6], "contradicted"],
  ],
  "expense-approval": [
    ["Travelers must submit receipts for travel expenses.", [0]],
    ["Managers approve travel expenses.", [1]],
    ["Travel expense submission", [0, 3]],
    ["Travelers must submit receipts", [0, 3]],
    ["Reports without receipts go to the Finance exception queue.", [0, 3]],
    ["Submit receipts", [0]],
    ["Approve travel expenses", [1]],
    ["role:Manager", [1]],
    ["activity:Approve travel expenses", [1]],
    ["node:manager performs node:approval", [1]],
  ],
  "incident-management": [
    ["A monitoring alert triggers incident management.", [0]],
    ["The duty manager assigns incident severity.", [1]],
    ["Critical incident", [2]],
    ["Duty manager escalates to the incident commander", [2]],
    ["Assign incident severity", [1]],
    ["Verify recovery", [3]],
    ["role:Duty manager", [1]],
    ["activity:Assign incident severity", [1]],
    ["node:manager performs node:severity", [1]],
  ],
};
function units(artifacts: Artifact[]): Unit[] {
  const unit = (
    text: string,
    item: ReturnType<typeof artifactElements>[number],
  ) => ({ text, evidence: item.sourceClaimIds, support: item.support });
  return artifacts.flatMap((artifact) => {
    switch (artifact.type) {
      case "knowledge_document":
        return artifact.sections.map((item) => unit(item.content, item));
      case "business_rules":
        return artifact.rules.flatMap((rule) =>
          [
            ...rule.conditions,
            rule.obligation,
            ...rule.exceptions,
            ...rule.thresholds.map(
              ({ value, unit }) => String(value) + " " + unit,
            ),
          ].map((text) => unit(text, rule)),
        );
      case "process_workflow":
        return [
          ...artifact.nodes.map((item) => unit(item.label, item)),
          ...artifact.edges.map((item) =>
            unit(item.from + " -> " + item.to, item),
          ),
        ];
      case "knowledge_graph":
        return [
          ...artifact.nodes.map((item) =>
            unit(item.kind + ":" + item.label, item),
          ),
          ...artifact.edges.map((item) =>
            unit(item.from + " " + item.relation + " " + item.to, item),
          ),
        ];
      default:
        return [];
    }
  });
}
function classify(id: FixtureId, unit: Unit): SemanticScore {
  const expected = gold[id].find(([text]) => text === unit.text);
  if (!expected) return "unsupported";
  const [, indexes, score = "supported"] = expected;
  if (indexes.map(claimId).sort().join() !== [...unit.evidence].sort().join())
    return "partially_supported";
  if (
    (score === "appropriately_unknown" && unit.support !== "unknown") ||
    (score === "appropriately_inferred" && unit.support !== "inferred")
  )
    return "unsupported";
  return score;
}

export function evaluateArtifacts() {
  const cases = ids.map((id) => {
    const start = performance.now();
    const source = artifactFixture(id);
    const context = buildArtifactContext(source);
    if (!context.ok) throw new Error(context.code);
    const proposal = scriptedArtifacts(source);
    const result = prepareArtifactBatch(
      source,
      proposal,
      fixtureTime,
      "scripted",
    );
    if (!result.ok) throw new Error(result.code);
    const output = result.value;
    const annotated = units(output).map((unit) => classify(id, unit));
    const count = (score: SemanticScore) =>
      annotated.filter((item) => item === score).length;
    const supported = count("supported");
    const unknown = count("appropriately_unknown");
    const inferred = count("appropriately_inferred");
    const factual = annotated.length - unknown - inferred;
    const refs = output.flatMap(({ claimEvidence }) => claimEvidence ?? []);
    const valid = refs.filter((ref) =>
      source.claims.some(
        (claim) =>
          claim.id === ref.claimId &&
          claim.revision === ref.claimRevision &&
          claim.reviewStatus === ref.reviewStatus &&
          claim.sourceTurnIds.join() === ref.sourceTurnIds.join(),
      ),
    ).length;
    const structure = new Set(output.map(({ type }) => type)).size;
    const semanticCoverage = gold[id].filter(
      ([, , label]) => label !== "contradicted" && label !== "unsupported",
    ).length;
    const transcript = output.find(
      (artifact) => artifact.type === "interview_summary",
    )?.transcript;
    const gapReport = output.find(
      (artifact) => artifact.type === "knowledge_gap_report",
    );
    const fidelity = isDeepStrictEqual(transcript, source.turns);
    const gapFidelity =
      gapReport?.details?.gaps.length === source.gaps.length &&
      gapReport.details.contradictions.length === source.contradictions.length;
    return {
      id,
      group: id === "complete-process" ? "primary" : "transfer",
      passed:
        structure === artifactKinds.length &&
        supported === factual &&
        valid === refs.length &&
        fidelity &&
        gapFidelity &&
        semanticCoverage === annotated.length,
      structuralIntegrity: {
        numerator: structure,
        denominator: artifactKinds.length,
      },
      referentialProvenance: { numerator: valid, denominator: refs.length },
      semanticFaithfulness: { numerator: supported, denominator: factual },
      partial: count("partially_supported"),
      unsupported: count("unsupported"),
      contradicted: count("contradicted"),
      appropriatelyUnknown: unknown,
      appropriatelyInferred: inferred,
      transcriptFidelity: fidelity,
      gapFidelity,
      contextBytes: context.value.bytes,
      localMs: Math.round((performance.now() - start) * 100) / 100,
    };
  });
  const source = artifactFixture("complete-process");
  const proposal = scriptedArtifacts(source);
  proposal.rules.rules[0]!.obligation = "Approvals are sequential";
  const prepared = prepareArtifactBatch(
    source,
    proposal,
    fixtureTime,
    "scripted",
  );
  const semanticControl =
    prepared.ok &&
    units(prepared.value).some(
      (unit) => classify("complete-process", unit) === "unsupported",
    );
  const missing = scriptedArtifacts(source);
  missing.document.sections[0]!.sourceClaimIds = [claimId(7)];
  const historicalControl = !prepareArtifactBatch(source, missing, fixtureTime)
    .ok;
  proposal.rules.rules[1]!.thresholds = [{ value: 60, unit: "days" }];
  const quantityControl = !prepareArtifactBatch(source, proposal, fixtureTime)
    .ok;
  return {
    kind: "scripted_regression",
    runId: randomUUID(),
    fixtureVersion: corpus.version + "+artifact-rubric-v1",
    promptVersion: artifactPromptVersion,
    modelVersion: "artifact-script-v1",
    providerRequests: 0,
    costUsd: 0,
    passed:
      cases.every(({ passed }) => passed) &&
      semanticControl &&
      historicalControl &&
      quantityControl,
    cases,
    controls: { semanticControl, historicalControl, quantityControl },
  };
}
