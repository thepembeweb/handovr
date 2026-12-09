import { describe, expect, it } from "vitest";
import { prepareArtifactBatch } from "../src/discovery/artifact-preparation.js";
import {
  artifactFixture,
  fixtureTime,
  scriptedArtifacts,
} from "./artifact-evaluation.js";
import type { ArtifactSynthesis } from "@handovr/contracts";

type Workflow = ArtifactSynthesis["workflow"];
type Rule = ArtifactSynthesis["rules"]["rules"][number];
function workflowSource(
  statement: string,
  swapped = false,
  condition?: string,
) {
  const source = artifactFixture("complete-process");
  source.claims[2]!.statement = statement;
  const proposal = scriptedArtifacts(source);
  proposal.workflow.nodes[0]!.label = "Finance verification";
  proposal.workflow.nodes[1]!.label = "SAP duplicate checking";
  const [from, to] = proposal.workflow.nodes.map(({ id }) => id);
  proposal.workflow.edges = [
    {
      id: "edge:proposed",
      from: swapped ? to! : from!,
      to: swapped ? from! : to!,
      condition,
      support: "direct",
      sourceClaimIds: [source.claims[2]!.id],
    },
  ];
  return { source, proposal };
}

function edge(output: ReturnType<typeof prepareArtifactBatch>) {
  if (!output.ok) throw new Error(output.code);
  return output.value.find((item) => item.type === "process_workflow")
    ?.edges[0];
}

describe("Directional qualification", () => {
  it.each([
    "Finance verification happens before SAP duplicate checking.",
    "SAP duplicate checking occurs after Finance verification.",
    "Finance verification is followed by SAP duplicate checking.",
    "First Finance verification, then SAP duplicate checking.",
    "After Finance verification, perform SAP duplicate checking.",
    "SAP duplicate checking begins once Finance verification is complete.",
  ])(
    "supports the stated direction and rejects the reversal for %s",
    (statement) => {
      const correct = workflowSource(statement);
      expect(
        edge(
          prepareArtifactBatch(correct.source, correct.proposal, fixtureTime),
        )?.support,
      ).toBe("direct");
      const reversed = workflowSource(statement, true);
      expect(
        prepareArtifactBatch(reversed.source, reversed.proposal, fixtureTime),
      ).toEqual({ ok: false, code: "invalid_graph" });
    },
  );

  it.each([
    "Finance verification and SAP duplicate checking are both done.",
    "After lunch, Finance verification and SAP duplicate checking are both done.",
    "Finance verification does not happen before SAP duplicate checking.",
    "Finance verification may happen before SAP duplicate checking.",
    "Finance verification and SAP duplicate checking happen independently.",
    "For emergency suppliers only, Finance verification happens before SAP duplicate checking.",
    "I am not sure whether Finance verification happens before SAP duplicate checking.",
  ])(
    "uses unknown rather than inferring an unestablished unconditional direction for %s",
    (statement) => {
      const { source, proposal } = workflowSource(statement);
      expect(
        edge(prepareArtifactBatch(source, proposal, fixtureTime)),
      ).toMatchObject({ support: "unknown", sourceClaimIds: [] });
    },
  );

  it("preserves a supported transition's exact conditional scope", () => {
    const condition = "For emergency suppliers only";
    const { source, proposal } = workflowSource(
      condition +
        ", Finance verification happens before SAP duplicate checking.",
      false,
      condition,
    );
    expect(
      edge(prepareArtifactBatch(source, proposal, fixtureTime)),
    ).toMatchObject({ support: "direct", condition });
  });

  it("qualifies a conflicting direction even if the response only cites one account", () => {
    const { source, proposal } = workflowSource(
      "Finance verification happens before SAP duplicate checking.",
    );
    source.claims[3]!.statement =
      "SAP duplicate checking happens before Finance verification.";
    expect(
      edge(prepareArtifactBatch(source, proposal, fixtureTime))?.support,
    ).toBe("inferred");
    source.historicalDependencies.push({
      claimId: source.claims[3]!.id,
      revision: 1,
      reviewStatus: "rejected",
      eligibility: "rejected",
      historicalStatement: source.claims[3]!.statement,
      use: "historical_only",
    });
    source.claims.splice(3, 1);
    // The legacy illustrative draft also used claim 4 in its document blocks.
    proposal.document.sections = proposal.document.sections.filter(
      ({ sourceClaimIds }) => !sourceClaimIds.includes("claim:fixture-4"),
    );
    proposal.workflow.nodes[1]!.sourceClaimIds = ["claim:fixture-3"];
    expect(
      edge(prepareArtifactBatch(source, proposal, fixtureTime))?.support,
    ).toBe("direct");
    source.historicalDependencies.at(-1)!.eligibility = "superseded";
    expect(
      edge(prepareArtifactBatch(source, proposal, fixtureTime))?.support,
    ).toBe("direct");
  });

  it("leaves start and end boundaries unknown and preserves a partial workflow", () => {
    const { source, proposal } = workflowSource(
      "Finance verification happens before SAP duplicate checking.",
    );
    const [first, last] = proposal.workflow.nodes;
    const extra: Workflow["nodes"] = [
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
    ];
    proposal.workflow.nodes.push(...extra);
    proposal.workflow.edges.push(
      {
        id: "edge:start",
        from: extra[0]!.id,
        to: first!.id,
        support: "direct",
        sourceClaimIds: [source.claims[2]!.id],
      },
      {
        id: "edge:end",
        from: last!.id,
        to: extra[1]!.id,
        support: "direct",
        sourceClaimIds: [source.claims[2]!.id],
      },
    );
    const result = prepareArtifactBatch(source, proposal, fixtureTime);
    if (!result.ok) throw new Error(result.code);
    expect(
      result.value
        .find((item) => item.type === "process_workflow")
        ?.edges.map(({ support }) => support),
    ).toEqual(["direct", "unknown", "unknown"]);
    proposal.workflow.edges = [];
    expect(prepareArtifactBatch(source, proposal, fixtureTime).ok).toBe(true);
  });

  it("supports a loop with explicitly distinct conditions", () => {
    const initial = "For initial checks";
    const rework = "For rework";
    const { source, proposal } = workflowSource(
      initial + ", Finance verification happens before SAP duplicate checking.",
      false,
      initial,
    );
    source.claims[3]!.statement =
      rework + ", SAP duplicate checking happens before Finance verification.";
    const [forward] = proposal.workflow.edges;
    proposal.workflow.edges.push({
      ...forward!,
      id: "edge:rework",
      from: forward!.to,
      to: forward!.from,
      condition: rework,
      sourceClaimIds: [source.claims[3]!.id],
    });
    const result = prepareArtifactBatch(source, proposal, fixtureTime);
    if (!result.ok) throw new Error(result.code);
    expect(
      result.value
        .find((item) => item.type === "process_workflow")
        ?.edges.map(({ support }) => support),
    ).toEqual(["direct", "direct"]);
  });

  it("uses the same directional evidence for typed graph precedes relations", () => {
    const { source, proposal } = workflowSource(
      "Finance verification happens before SAP duplicate checking.",
    );
    proposal.graph.nodes = proposal.workflow.nodes.map(
      ({ id, label, sourceClaimIds, support }) => ({
        id,
        label,
        sourceClaimIds,
        support,
        kind: "activity",
      }),
    );
    const [from, to] = proposal.graph.nodes.map(({ id }) => id);
    proposal.graph.edges = [
      {
        id: "edge:ordering",
        from: from!,
        to: to!,
        label: "precedes",
        relation: "precedes",
        support: "direct",
        sourceClaimIds: [source.claims[2]!.id],
      },
    ];
    const result = prepareArtifactBatch(source, proposal, fixtureTime);
    if (!result.ok) throw new Error(result.code);
    expect(
      result.value.find((item) => item.type === "knowledge_graph")?.edges[0]
        ?.support,
    ).toBe("direct");
    proposal.graph.edges[0] = {
      ...proposal.graph.edges[0]!,
      from: to!,
      to: from!,
    };
    expect(prepareArtifactBatch(source, proposal, fixtureTime)).toEqual({
      ok: false,
      code: "invalid_graph",
    });
  });
});

describe("Unknown support", () => {
  it.each([
    "The Compliance team should review weekly.",
    "Unknown whether the CFO approves, but emergency approval requires the CFO.",
    "Who checks expiry? Finance must do so weekly.",
  ])("rejects a factual document assertion labelled unknown", (content) => {
    const source = artifactFixture("complete-process");
    const proposal = scriptedArtifacts(source);
    proposal.document.sections[3]!.content = content;
    expect(prepareArtifactBatch(source, proposal, fixtureTime)).toEqual({
      ok: false,
      code: "invalid_output",
    });
  });

  it("keeps a genuine ownership question and the authoritative gap", () => {
    const source = artifactFixture("complete-process");
    const proposal = scriptedArtifacts(source);
    proposal.document.sections[3]!.content = "Who owns this process?";
    expect(prepareArtifactBatch(source, proposal, fixtureTime).ok).toBe(true);
  });

  it.each([
    "workflow node",
    "graph node",
    "graph edge",
    "workflow edge",
    "unknown branch",
  ] as const)("keeps fabricated content out of a %s", (kind) => {
    const source = artifactFixture("complete-process");
    const proposal = scriptedArtifacts(source);
    if (kind === "workflow node")
      proposal.workflow.nodes[0] = {
        ...proposal.workflow.nodes[0]!,
        label: "CFO audits monthly",
        kind: "unknown",
        support: "unknown",
        sourceClaimIds: [],
      };
    if (kind === "graph node")
      proposal.graph.nodes[0] = {
        ...proposal.graph.nodes[0]!,
        label: "CFO",
        support: "unknown",
        sourceClaimIds: [],
      };
    if (kind === "graph edge")
      proposal.graph.edges[0] = {
        ...proposal.graph.edges[0]!,
        label: "Approves every supplier",
        support: "unknown",
        sourceClaimIds: [],
      };
    if (kind === "workflow edge")
      proposal.workflow.edges[0]!.condition = "CFO approves every supplier";
    if (kind === "unknown branch") {
      proposal.workflow.nodes[0]!.kind = "decision";
      proposal.workflow.unknownBranches = [
        {
          nodeId: proposal.workflow.nodes[0]!.id,
          description: "Outcome is unknown.",
        },
      ];
      expect(prepareArtifactBatch(source, proposal, fixtureTime).ok).toBe(true);
      proposal.workflow.unknownBranches[0]!.description =
        "The CFO authorizes overrides.";
    }
    expect(prepareArtifactBatch(source, proposal, fixtureTime)).toEqual({
      ok: false,
      code: "invalid_graph",
    });
  });
});

describe("Rule semantic qualification", () => {
  function example(statement: string, input: Partial<Rule>) {
    const source = artifactFixture("complete-process");
    const proposal = scriptedArtifacts(source);
    source.claims[5]!.statement = statement;
    proposal.rules.rules = [
      {
        id: "rule:descriptive",
        conditions: [],
        obligation: statement,
        exceptions: [],
        thresholds: [],
        executable: false,
        support: "direct",
        sourceClaimIds: [source.claims[5]!.id],
        ...input,
      },
    ];
    return prepareArtifactBatch(source, proposal, fixtureTime);
  }

  it.each([
    [
      "Only emergency suppliers require Finance and Procurement approval.",
      { obligation: "All suppliers require Finance and Procurement approval." },
    ],
    [
      "Emergency suppliers require Finance and Procurement approval.",
      { obligation: "Emergency suppliers require Finance approval." },
    ],
    [
      "Emergency suppliers require Finance and Procurement approval.",
      {
        obligation:
          "Emergency suppliers require Finance or Procurement approval.",
      },
    ],
    [
      "Finance verifies each application.",
      { obligation: "Finance approves each application." },
    ],
    [
      "Emergency suppliers require Finance and Procurement approval.",
      {
        obligation:
          "Emergency suppliers require Finance then Procurement approval.",
      },
    ],
    [
      "Emergency approval expires after 30 days.",
      { thresholds: [{ value: 60, unit: "days" }] },
    ],
    [
      "Standard approval expires after 60 days; emergency approval expires after 30 days.",
      {
        conditions: ["emergency approval"],
        obligation: "expires after 60 days",
        thresholds: [{ value: 60, unit: "days" }],
      },
    ],
    [
      "Emergency approval expires after 30 calendar days.",
      { thresholds: [{ value: 30, unit: "business days" }] },
    ],
    [
      "Expenses over R10,000 require manager approval.",
      { obligation: "Expenses of R10,000 or more require manager approval." },
    ],
    [
      "Apply fast review for amounts at most R10,000.",
      { obligation: "Apply fast review for amounts at least R10,000." },
    ],
    [
      "Do not activate an unverified supplier.",
      { obligation: "Activate unverified suppliers." },
    ],
    [
      "Do not activate an unverified supplier.",
      {
        conditions: ["Do not use procurement"],
        obligation: "Activate unverified suppliers.",
      },
    ],
    [
      "Approval is mandatory except during the documented emergency procedure.",
      { obligation: "Approval is mandatory." },
    ],
    [
      "Emergency suppliers require Finance approval.",
      {
        support: "unknown",
        sourceClaimIds: [],
        thresholds: [{ value: 30, unit: "days" }],
      },
    ],
  ] satisfies Array<[string, Partial<Rule>]>)(
    "rejects a material change to %s",
    (statement, input) => {
      expect(example(statement, input)).toEqual({
        ok: false,
        code: "invalid_rule",
      });
    },
  );

  it.each([
    [
      "For emergency suppliers only, Finance and Procurement must approve.",
      {
        conditions: ["For emergency suppliers only"],
        obligation: "Finance and Procurement must approve",
      },
    ],
    [
      "Standard approval expires after 60 days; emergency approval expires after 30 days.",
      {
        conditions: ["emergency approval"],
        obligation: "expires after 30 days",
        thresholds: [{ value: 30, unit: "days" }],
      },
    ],
    [
      "Expenses over R10,000 require manager approval.",
      {
        conditions: ["Expenses over R10,000"],
        obligation: "require manager approval",
        thresholds: [{ value: 10000, unit: "R" }],
      },
    ],
    [
      "Approval is mandatory except during the documented emergency procedure.",
      {
        obligation: "Approval is mandatory",
        exceptions: ["except during the documented emergency procedure"],
      },
    ],
    [
      "Do not activate an unverified supplier unless the documented emergency exception applies.",
      {
        obligation: "Do not activate an unverified supplier",
        exceptions: ["unless the documented emergency exception applies"],
      },
    ],
  ] satisfies Array<[string, Partial<Rule>]>)(
    "retains the complete consequential meaning of %s",
    (statement, input) => {
      expect(example(statement, input).ok).toBe(true);
    },
  );
});
