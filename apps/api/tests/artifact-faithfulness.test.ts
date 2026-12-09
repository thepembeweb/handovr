import { describe, expect, it } from "vitest";
import { prepareArtifactBatch } from "../src/discovery/artifact-preparation.js";
import {
  artifactFixture,
  fixtureTime,
  scriptedArtifacts,
} from "./artifact-evaluation.js";

describe("M4-R01 review reproductions", () => {
  it("rejects a proposed ordering when the cited claim establishes the reverse", () => {
    const source = artifactFixture("complete-process");
    source.claims[2]!.statement =
      "Verify banking details before the SAP duplicate check.";
    const proposal = scriptedArtifacts(source);
    proposal.workflow.nodes[0]!.label = "SAP duplicate check";
    proposal.workflow.edges[0] = {
      ...proposal.workflow.edges[0]!,
      support: "direct",
      sourceClaimIds: [source.claims[2]!.id],
    };
    expect(prepareArtifactBatch(source, proposal, fixtureTime)).toEqual({
      ok: false,
      code: "invalid_graph",
    });
  });

  it("rejects an unknown-labelled factual business obligation", () => {
    const source = artifactFixture("complete-process");
    const proposal = scriptedArtifacts(source);
    proposal.rules.rules[0] = {
      ...proposal.rules.rules[0]!,
      support: "unknown",
      sourceClaimIds: [],
      obligation: "The CFO must approve every emergency supplier.",
    };
    expect(prepareArtifactBatch(source, proposal, fixtureTime)).toEqual({
      ok: false,
      code: "invalid_rule",
    });
  });

  it("rejects a rule that broadens emergency-only applicability", () => {
    const source = artifactFixture("complete-process");
    const proposal = scriptedArtifacts(source);
    proposal.rules.rules[0]!.conditions = ["All supplier activation"];
    expect(prepareArtifactBatch(source, proposal, fixtureTime)).toEqual({
      ok: false,
      code: "invalid_rule",
    });
  });
});
