import { describe, expect, it } from "vitest";
import { artifactProposalSchema, artifactSchema } from "../src/artifacts.js";

const time = "2026-12-08T09:00:00Z";
const metadata = {
  id: "artifact:one",
  projectId: "project:one",
  interviewId: "interview:one",
  version: 1,
  claimDependencies: [{ claimId: "claim:one", claimRevision: 0 }],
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
  type: "process_workflow",
  nodes: [node],
  edges: [edge],
  unknownBranches: [],
};
const graph = {
  type: "knowledge_graph",
  nodes: [
    {
      id: node.id,
      label: node.label,
      support: node.support,
      sourceClaimIds: node.sourceClaimIds,
    },
  ],
  edges: [{ ...edge, label: "related" }],
};
const rule = {
  type: "business_rules",
  rules: [
    {
      id: "rule:one",
      conditions: [],
      obligation: "Review",
      thresholds: [],
      exceptions: [],
      executable: false,
      support: "direct",
      sourceClaimIds: ["claim:one"],
    },
  ],
};

describe("artifact proposal structure", () => {
  it("accepts rules, workflows, graphs, inference and structural nodes", () => {
    for (const proposal of [
      rule,
      workflow,
      graph,
      {
        ...workflow,
        nodes: [
          { ...node, support: "inferred" },
          {
            id: "node:start",
            label: "Start",
            kind: "start",
            support: "unknown",
            sourceClaimIds: [],
          },
          {
            id: "node:end",
            label: "End",
            kind: "end",
            support: "unknown",
            sourceClaimIds: [],
          },
        ],
      },
    ])
      expect(artifactProposalSchema.safeParse(proposal).success).toBe(true);
  });
  it.each([
    [
      "rule without evidence",
      { ...rule, rules: [{ ...rule.rules[0], sourceClaimIds: [] }] },
    ],
    [
      "executable rule",
      { ...rule, rules: [{ ...rule.rules[0], executable: true }] },
    ],
    ["duplicate workflow node", { ...workflow, nodes: [node, node] }],
    ["duplicate workflow edge", { ...workflow, edges: [edge, edge] }],
    [
      "missing workflow source",
      { ...workflow, edges: [{ ...edge, from: "node:missing" }] },
    ],
    [
      "missing workflow target",
      { ...workflow, edges: [{ ...edge, to: "node:missing" }] },
    ],
    [
      "invalid unknown branch",
      {
        ...workflow,
        unknownBranches: [{ nodeId: "node:missing", description: "Unknown" }],
      },
    ],
    [
      "unsupported workflow",
      { ...workflow, edges: [{ ...edge, sourceClaimIds: [] }] },
    ],
    [
      "duplicate graph node",
      { ...graph, nodes: [graph.nodes[0], graph.nodes[0]] },
    ],
    [
      "dangling graph relationship",
      { ...graph, edges: [{ ...graph.edges[0], to: "node:missing" }] },
    ],
    ["missing relationship label", { ...graph, edges: [edge] }],
    [
      "unsupported relationship",
      { ...graph, edges: [{ ...graph.edges[0], sourceClaimIds: [] }] },
    ],
    [
      "unknown with evidence",
      { ...workflow, nodes: [{ ...node, support: "unknown" }] },
    ],
  ])("rejects %s in proposals and persisted artifacts", (_name, proposal) => {
    expect(artifactProposalSchema.safeParse(proposal).success).toBe(false);
    expect(artifactSchema.safeParse({ ...metadata, ...proposal }).success).toBe(
      false,
    );
  });
  it.each([
    { id: "artifact:one" },
    { projectId: "project:one" },
    { interviewId: "interview:one" },
    { version: 1 },
    { claimDependencies: [] },
    { reviewStatus: "reviewed" },
    { staleness: { stale: false } },
    { generation: { generatedAt: time } },
    { createdAt: time },
  ])("rejects server-owned metadata %o", (extra) => {
    expect(
      artifactProposalSchema.safeParse({ ...workflow, ...extra }).success,
    ).toBe(false);
  });
});
