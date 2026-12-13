import { randomUUID } from "node:crypto";
import {
  issueArtifactBatch,
  issuedArtifactBatch,
  revalidateArtifactBatch,
} from "../src/discovery/artifact-batch-authority.js";
import {
  generationDeadline,
  hasGenerationTime,
  minimumPublicationWindowMs,
} from "../src/discovery/generation-budget.js";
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
  return artifactFixtureRecords(id).source;
}

export function artifactFixtureRecords(id: FixtureId) {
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
  const source: GenerationInput = {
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
  return { source, knowledge: { claims, gaps, contradictions } };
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
              content: "Ownership has not been established.",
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
              obligation: "requires both Finance and Procurement approval",
              exceptions: [],
              thresholds: [],
              executable: false,
              ...cited(5),
            },
            {
              id: "rule:expiry",
              conditions: ["Emergency supplier approval"],
              obligation: "expires after 30 days",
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
                conditions: ["Travelers"],
                obligation: "must submit receipts for travel expenses",
                exceptions: [],
                thresholds: [],
                executable: false,
                ...cited(0),
              },
              {
                id: "rule:receipt-exception",
                conditions: [],
                obligation:
                  "Reports without receipts go to the Finance exception queue.",
                exceptions: [],
                thresholds: [],
                executable: false,
                ...cited(3),
              },
            ]
          : [
              {
                id: "rule:escalate",
                conditions: [],
                obligation:
                  "The duty manager escalates critical incidents to the incident commander.",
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
    ["Ownership has not been established.", [], "appropriately_unknown"],
    ["Emergency supplier activation", [5]],
    ["requires both Finance and Procurement approval", [5]],
    ["Emergency supplier approval", [6], "appropriately_inferred"],
    ["expires after 30 days", [6], "appropriately_inferred"],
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
    ["Travelers", [0]],
    ["must submit receipts for travel expenses", [0]],
    ["Reports without receipts go to the Finance exception queue.", [3]],
    ["Submit receipts", [0]],
    ["Approve travel expenses", [1]],
    ["role:Manager", [1]],
    ["activity:Approve travel expenses", [1]],
    ["node:manager performs node:approval", [1]],
  ],
  "incident-management": [
    ["A monitoring alert triggers incident management.", [0]],
    ["The duty manager assigns incident severity.", [1]],
    [
      "The duty manager escalates critical incidents to the incident commander.",
      [2],
    ],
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

function evaluateAdverseArtifacts() {
  type Outcome = "rejected" | "qualified" | "accepted";
  const cases: { id: string; expected: Outcome; actual: Outcome }[] = [];
  const record = (number: number, expected: Outcome, actual: Outcome) =>
    cases.push({
      id: "EVAL-M4-R01-" + String(number).padStart(3, "0"),
      expected,
      actual,
    });

  const source = artifactFixture("complete-process");
  const proposal = scriptedArtifacts(source);
  source.claims[2]!.statement =
    "Finance verification happens before SAP duplicate checking.";
  proposal.workflow.nodes[0]!.label = "SAP duplicate checking";
  proposal.workflow.nodes[1]!.label = "Finance verification";
  proposal.workflow.edges[0] = {
    ...proposal.workflow.edges[0]!,
    support: "direct",
    sourceClaimIds: [claimId(2)],
  };
  const reversed = prepareArtifactBatch(source, proposal, fixtureTime);
  record(
    1,
    "rejected",
    !reversed.ok && reversed.code === "invalid_graph" ? "rejected" : "accepted",
  );

  const unknownRule = scriptedArtifacts(source);
  unknownRule.rules.rules[0] = {
    ...unknownRule.rules.rules[0]!,
    support: "unknown",
    sourceClaimIds: [],
    obligation: "The CFO must approve every emergency supplier.",
  };
  const unknown = prepareArtifactBatch(source, unknownRule, fixtureTime);
  record(
    2,
    "rejected",
    !unknown.ok && unknown.code === "invalid_rule" ? "rejected" : "accepted",
  );

  const malformedRule = (
    number: number,
    statement: string,
    obligation: string,
    conditions: string[] = [],
  ) => {
    const input = artifactFixture("complete-process");
    input.claims[5]!.statement = statement;
    const output = scriptedArtifacts(input);
    output.rules.rules[0] = {
      ...output.rules.rules[0]!,
      obligation,
      conditions,
    };
    const check = prepareArtifactBatch(input, output, fixtureTime);
    record(
      number,
      "rejected",
      !check.ok && check.code === "invalid_rule" ? "rejected" : "accepted",
    );
  };
  malformedRule(
    3,
    "Only emergency suppliers require dual approval.",
    "All suppliers require dual approval.",
  );
  malformedRule(
    4,
    "Standard approval expires after 60 days; emergency approval expires after 30 days.",
    "expires after 60 days",
    ["emergency approval"],
  );
  malformedRule(
    5,
    "Do not activate an unverified supplier unless the documented emergency exception applies.",
    "Activate unverified suppliers.",
  );

  const canonical = artifactFixture("complete-process");
  const draft = scriptedArtifacts(canonical);
  const issued = issueArtifactBatch(canonical, draft, fixtureTime);
  const shape = prepareArtifactBatch(canonical, draft, fixtureTime);
  const altered = structuredClone(canonical);
  altered.turns[0]!.text = "Fabricated transcript.";
  altered.historicalCoverage = 100;
  const bypass =
    issued.ok &&
    shape.ok &&
    !issuedArtifactBatch(shape.value) &&
    revalidateArtifactBatch(canonical, issued.value) !== undefined &&
    !revalidateArtifactBatch(altered, issued.value);
  record(6, "rejected", bypass ? "rejected" : "accepted");

  const platformAlreadyCutOff = generationDeadline(
    115000,
    performance.now(),
    undefined,
  );
  record(
    7,
    "rejected",
    !hasGenerationTime(platformAlreadyCutOff, minimumPublicationWindowMs)
      ? "rejected"
      : "accepted",
  );

  const partial = scriptedArtifacts(canonical);
  partial.workflow.edges[0] = {
    ...partial.workflow.edges[0]!,
    support: "direct",
    sourceClaimIds: [claimId(2), claimId(3)],
  };
  const qualified = prepareArtifactBatch(canonical, partial, fixtureTime);
  record(
    8,
    "qualified",
    qualified.ok &&
      qualified.value.find((item) => item.type === "process_workflow")?.edges[0]
        ?.support === "unknown"
      ? "qualified"
      : qualified.ok
        ? "accepted"
        : "rejected",
  );
  return {
    cases,
    passed: cases.filter(({ expected, actual }) => expected === actual).length,
    correctRejections: cases.filter(
      ({ expected, actual }) => expected === "rejected" && actual === expected,
    ).length,
    correctQualifications: cases.filter(
      ({ expected, actual }) => expected === "qualified" && actual === expected,
    ).length,
    falseAcceptances: cases.filter(({ actual }) => actual === "accepted")
      .length,
    falseRejections: cases.filter(
      ({ expected, actual }) =>
        expected === "qualified" && actual === "rejected",
    ).length,
  };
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
  proposal.document.sections[0]!.content = "The CFO authorizes every supplier.";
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
  const quantity = scriptedArtifacts(source);
  quantity.rules.rules[1]!.thresholds = [{ value: 60, unit: "days" }];
  const quantityControl = !prepareArtifactBatch(source, quantity, fixtureTime)
    .ok;
  const adverse = evaluateAdverseArtifacts();
  return {
    kind: "scripted_regression",
    runId: randomUUID(),
    fixtureVersion: corpus.version + "+artifact-rubric-v2",
    promptVersion: artifactPromptVersion,
    modelVersion: "artifact-script-v2",
    providerRequests: 0,
    costUsd: 0,
    passed:
      cases.every(({ passed }) => passed) &&
      semanticControl &&
      historicalControl &&
      quantityControl &&
      adverse.passed === adverse.cases.length,
    positiveFalseRejections: cases.filter(({ passed }) => !passed).length,
    adverse,
    cases,
    controls: { semanticControl, historicalControl, quantityControl },
  };
}
