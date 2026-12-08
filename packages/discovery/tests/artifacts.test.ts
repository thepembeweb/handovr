import { describe, expect, it } from "vitest";
import {
  artifactSchema,
  knowledgeClaimSchema,
  type Artifact,
} from "@handovr/contracts";
import {
  shouldMarkArtifactStale,
  validateArtifactAdmission,
  inspectHistoricalArtifact,
  validateArtifactClaimReferences,
  type ArtifactSourceClaim,
} from "../src/evidence.js";

const time = "2026-12-08T09:00:00Z";
const claim: ArtifactSourceClaim = {
  id: "claim:one",
  projectId: "project:one",
  interviewId: "interview:one",
  type: "fact",
  statement: "Fact",
  sourceTurnIds: ["turn:one"],
  confidence: 1,
  reviewStatus: "draft",
  revision: 5,
  createdAt: time,
  updatedAt: time,
  superseded: false,
};
const base = {
  id: "artifact:one",
  projectId: "project:one",
  interviewId: "interview:one",
  version: 1,
  claimDependencies: [{ claimId: "claim:one", claimRevision: 5 }],
  reviewStatus: "draft",
  generation: { generatedAt: time },
  staleness: { stale: false },
  createdAt: time,
  updatedAt: time,
};
const node = {
  id: "node:one",
  label: "Step",
  kind: "activity",
  support: "direct",
  sourceClaimIds: ["claim:one"],
};
const edge = {
  id: "edge:one",
  from: "node:one",
  to: "node:one",
  support: "direct",
  sourceClaimIds: ["claim:one"],
};
const workflow = {
  ...base,
  type: "process_workflow",
  nodes: [node],
  edges: [edge],
  unknownBranches: [],
};
const ctx = {
  turns: [
    {
      id: "turn:one",
      projectId: "project:one",
      interviewId: "interview:one",
      role: "user" as const,
      finalTranscript: true,
      interrupted: false,
    },
  ],
  gaps: [],
  contradictions: [],
};
const parse = (input: unknown): Artifact => artifactSchema.parse(input);

describe("artifact structure and scope", () => {
  it("accepts supported workflow, including repeated use and loops", () => {
    expect(() =>
      validateArtifactClaimReferences(parse(workflow), [claim], ctx),
    ).not.toThrow();
  });

  describe("new artifact admission", () => {
    it("accepts a current draft and preserves historical snapshots", () => {
      const artifact = parse(workflow);
      expect(() =>
        validateArtifactAdmission(artifact, [claim], ctx),
      ).not.toThrow();
      const changed = { ...claim, revision: 6 };
      expect(() =>
        validateArtifactClaimReferences(artifact, [changed], ctx),
      ).not.toThrow();
      expect(() =>
        validateArtifactAdmission(artifact, [changed], ctx),
      ).toThrow();
      expect(shouldMarkArtifactStale(artifact, [changed], ctx.turns)).toBe(
        true,
      );
      expect(inspectHistoricalArtifact(artifact, [changed], ctx)).toMatchObject(
        {
          stale: true,
          dependencies: [
            {
              claimId: claim.id,
              recordedRevision: 5,
              currentRevision: 6,
              status: "stale",
            },
          ],
        },
      );
      expect(
        inspectHistoricalArtifact(artifact, [], ctx).dependencies[0]?.status,
      ).toBe("unavailable");
      expect(artifact.claimDependencies[0]?.claimRevision).toBe(5);
    });
    it.each([
      ["older", [{ ...claim, revision: 6 }]],
      ["newer", [{ ...claim, revision: 4 }]],
      ["missing", []],
      ["rejected", [{ ...claim, reviewStatus: "rejected" as const }]],
      ["superseded", [{ ...claim, superseded: true }]],
      ["project", [{ ...claim, projectId: "project:other" }]],
      ["interview", [{ ...claim, interviewId: "interview:other" }]],
      ["ambiguous", [claim, claim]],
    ])("rejects %s dependency and marks it stale", (_label, claims) => {
      const artifact = parse(workflow);
      expect(() => validateArtifactAdmission(artifact, claims, ctx)).toThrow();
      expect(shouldMarkArtifactStale(artifact, claims, ctx.turns)).toBe(true);
    });
    it("rejects invalid evidence, reviewed state, and one invalid dependency among several", () => {
      const artifact = parse(workflow);
      const withoutSupersessionState = knowledgeClaimSchema.parse(claim);
      expect(() =>
        // @ts-expect-error Runtime admission must reject missing authoritative supersession state.
        validateArtifactAdmission(artifact, [withoutSupersessionState], ctx),
      ).toThrow();
      expect(() =>
        validateArtifactAdmission(artifact, [claim], { ...ctx, turns: [] }),
      ).toThrow();
      expect(() =>
        validateArtifactAdmission(
          parse({ ...workflow, reviewStatus: "reviewed" }),
          [claim],
          ctx,
        ),
      ).toThrow();
      const second = { ...claim, id: "claim:two", revision: 3 };
      const multiple = parse({
        ...workflow,
        claimDependencies: [
          ...base.claimDependencies,
          { claimId: second.id, claimRevision: 3 },
        ],
        nodes: [{ ...node, sourceClaimIds: ["claim:one", "claim:two"] }],
      });
      expect(() =>
        validateArtifactAdmission(
          multiple,
          [claim, { ...second, revision: 4 }],
          ctx,
        ),
      ).toThrow();
    });
  });
  it("rejects unsupported direct nodes and edges", () => {
    expect(
      artifactSchema.safeParse({
        ...workflow,
        nodes: [{ ...node, sourceClaimIds: [] }],
      }).success,
    ).toBe(false);
    expect(
      artifactSchema.safeParse({
        ...workflow,
        edges: [{ ...edge, sourceClaimIds: [] }],
      }).success,
    ).toBe(false);
  });
  it("accepts supported inference and explicit unknown branches", () => {
    expect(
      artifactSchema.safeParse({
        ...workflow,
        nodes: [
          { ...node, support: "inferred" },
          {
            id: "node:unknown",
            label: "Unknown",
            kind: "unknown",
            support: "unknown",
            sourceClaimIds: [],
          },
        ],
        unknownBranches: [{ nodeId: "node:unknown", description: "Not known" }],
      }).success,
    ).toBe(true);
  });
  it("rejects duplicate nodes, edges, dangling endpoints and unknown branches", () => {
    for (const invalid of [
      { nodes: [node, node] },
      { edges: [edge, edge] },
      { edges: [{ ...edge, from: "node:missing" }] },
      { edges: [{ ...edge, to: "node:missing" }] },
      { unknownBranches: [{ nodeId: "node:missing", description: "Unknown" }] },
    ])
      expect(
        artifactSchema.safeParse({ ...workflow, ...invalid }).success,
      ).toBe(false);
  });
  it("requires graph relationship labels and evidence", () => {
    const graph = {
      ...base,
      type: "knowledge_graph",
      nodes: [
        {
          id: "node:one",
          label: "Entity",
          support: "direct",
          sourceClaimIds: ["claim:one"],
        },
      ],
      edges: [{ ...edge, label: "relates to" }],
    };
    expect(artifactSchema.safeParse(graph).success).toBe(true);
    expect(
      artifactSchema.safeParse({ ...graph, edges: [{ ...edge }] }).success,
    ).toBe(false);
    expect(
      artifactSchema.safeParse({
        ...graph,
        edges: [{ ...edge, label: "relation", sourceClaimIds: [] }],
      }).success,
    ).toBe(false);
  });
  it("rejects undeclared, unknown and out-of-scope dependencies", () => {
    expect(
      artifactSchema.safeParse({ ...workflow, claimDependencies: [] }).success,
    ).toBe(false);
    const artifact = parse(workflow);
    expect(() => validateArtifactClaimReferences(artifact, [], ctx)).toThrow();
    expect(() =>
      validateArtifactClaimReferences(
        artifact,
        [{ ...claim, projectId: "project:other" }],
        ctx,
      ),
    ).toThrow();
    expect(() =>
      validateArtifactClaimReferences(
        artifact,
        [{ ...claim, interviewId: "interview:other" }],
        ctx,
      ),
    ).toThrow();
    expect(() =>
      validateArtifactClaimReferences(artifact, [claim, claim], ctx),
    ).toThrow();
  });
  it("isolates nested rule, workflow edge and graph relationship claims", () => {
    const rule = {
      ...base,
      type: "business_rules",
      rules: [
        {
          id: "rule:one",
          conditions: ["When needed"],
          obligation: "Approval required",
          thresholds: [],
          exceptions: [],
          executable: false,
          support: "direct",
          sourceClaimIds: ["claim:one"],
        },
      ],
    };
    const graph = {
      ...base,
      type: "knowledge_graph",
      nodes: [
        {
          id: "node:one",
          label: "Entity",
          support: "direct",
          sourceClaimIds: ["claim:one"],
        },
      ],
      edges: [{ ...edge, label: "related" }],
    };
    for (const payload of [rule, workflow, graph]) {
      const artifact = parse(payload);
      expect(() =>
        validateArtifactClaimReferences(
          artifact,
          [{ ...claim, projectId: "project:other" }],
          ctx,
        ),
      ).toThrow();
      expect(() =>
        validateArtifactClaimReferences(artifact, [], ctx),
      ).toThrow();
    }
    expect(
      artifactSchema.safeParse({
        ...rule,
        rules: [{ ...rule.rules[0], executable: true }],
      }).success,
    ).toBe(false);
  });
  it("checks source turns and report reference scope", () => {
    const summary = parse({
      ...base,
      type: "interview_summary",
      sections: [
        { content: "Fact", support: "direct", sourceClaimIds: ["claim:one"] },
      ],
      sourceTurnIds: ["turn:one"],
    });
    expect(() =>
      validateArtifactClaimReferences(summary, [claim], { ...ctx, turns: [] }),
    ).toThrow();
    const report = parse({
      ...base,
      type: "knowledge_gap_report",
      gapIds: ["gap:one"],
      contradictionIds: [],
    });
    expect(() =>
      validateArtifactClaimReferences(report, [claim], ctx),
    ).toThrow();
  });
});

describe("claim revision snapshots", () => {
  it.each([
    [1, 5, 5, false],
    [1, 5, 6, true],
    [10, 2, 2, false],
    [10, 2, 3, true],
    [2, 7, 7, false],
  ] as const)(
    "compares claim revisions, not artifact version %s",
    (version, stored, current, expected) => {
      const artifact = parse({
        ...workflow,
        version,
        claimDependencies: [{ claimId: "claim:one", claimRevision: stored }],
      });
      expect(
        shouldMarkArtifactStale(
          artifact,
          [{ ...claim, revision: current }],
          ctx.turns,
        ),
      ).toBe(expected);
    },
  );
  it("conservatively treats missing, rejected, superseded and out-of-scope claims as stale", () => {
    const artifact = parse(workflow);
    for (const claims of [
      [],
      [{ ...claim, reviewStatus: "rejected" as const }],
      [{ ...claim, superseded: true }],
      [{ ...claim, projectId: "project:other" }],
      [claim, claim],
    ]) {
      expect(shouldMarkArtifactStale(artifact, claims, ctx.turns)).toBe(true);
    }
  });
  it("rejects duplicate snapshots", () => {
    expect(
      artifactSchema.safeParse({
        ...workflow,
        claimDependencies: [
          ...base.claimDependencies,
          { claimId: "claim:one", claimRevision: 6 },
        ],
      }).success,
    ).toBe(false);
  });
  it("accepts regenerated snapshots and retains already-stale state", () => {
    const regenerated = parse({
      ...workflow,
      version: 2,
      claimDependencies: [{ claimId: "claim:one", claimRevision: 6 }],
    });
    expect(
      shouldMarkArtifactStale(
        regenerated,
        [{ ...claim, revision: 6 }],
        ctx.turns,
      ),
    ).toBe(false);
    expect(
      shouldMarkArtifactStale(
        parse({ ...workflow, staleness: { stale: true } }),
        [claim],
        ctx.turns,
      ),
    ).toBe(true);
  });
  it("detects one changed claim among multiple dependencies", () => {
    const second = { ...claim, id: "claim:two", revision: 3 };
    const artifact = parse({
      ...workflow,
      claimDependencies: [
        ...base.claimDependencies,
        { claimId: second.id, claimRevision: 3 },
      ],
      nodes: [{ ...node, sourceClaimIds: ["claim:one", "claim:two"] }],
    });
    expect(shouldMarkArtifactStale(artifact, [claim, second], ctx.turns)).toBe(
      false,
    );
    expect(
      shouldMarkArtifactStale(
        artifact,
        [claim, { ...second, revision: 4 }],
        ctx.turns,
      ),
    ).toBe(true);
    expect(shouldMarkArtifactStale(artifact, [claim, second], [])).toBe(true);
  });
});
