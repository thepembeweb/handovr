import { describe, expect, it } from "vitest";
import {
  matches,
  metric,
  readGold,
  runEvaluation,
  runScenario,
  scoreScenario,
  supplierInterview,
} from "./evaluation/evaluation.js";

describe("scripted evaluation harness", () => {
  it("loads eight fully annotated primary cases and two transfer cases", () => {
    const gold = readGold();
    expect(
      gold.scenarios.filter((item) => item.group === "primary"),
    ).toHaveLength(8);
    expect(
      gold.scenarios.filter((item) => item.group === "transfer"),
    ).toHaveLength(2);
    expect(JSON.stringify(gold)).not.toContain("ANNOTATION_PENDING");
    expect(new Set(gold.scenarios.map((item) => item.id)).size).toBe(10);
  });

  it("matches records only once and treats empty denominators as unmeasured", () => {
    expect(matches(["a", "b"], ["a", "a", "c"])).toBe(1);
    expect(metric(1, 4)).toEqual({ numerator: 1, denominator: 4, rate: 0.25 });
    expect(metric(0, 0)).toEqual({ numerator: 0, denominator: 0, rate: null });
  });

  it("keeps failures visible and measures unmatched scoped claims separately from provenance", async () => {
    const scenario = readGold().scenarios.find(
      (item) => item.id === "missing-approval",
    )!;
    const actual = await runScenario(scenario);
    const expected = { ...scenario, claims: [] };
    const report = scoreScenario(expected, actual);
    expect(report.failures).toContain("claim_matching");
    expect(report.metrics.claimPrecision).toMatchObject({
      numerator: 0,
      denominator: 1,
      rate: 0,
    });
    expect(report.metrics.provenance).toMatchObject({
      numerator: 1,
      denominator: 1,
      rate: 1,
    });
  });

  it("regresses the primary and transfer groups without implying real-model results", async () => {
    const report = await runEvaluation();
    expect(report).toMatchObject({
      kind: "scripted_regression",
      realModelQuality: "unmeasured",
      callerLatency: "unmeasured",
      humanSemanticSupport: "unmeasured",
      primary: {
        cases: 8,
        passed: 8,
        metrics: { security: { numerator: 5, denominator: 5 } },
      },
      transfer: { cases: 2, passed: 2 },
      remediationR02: {
        cases: 7,
        passed: 7,
        metrics: {
          callerIntent: { numerator: 5, denominator: 5 },
          contextualQualification: { numerator: 3, denominator: 3 },
          modelInvocations: { numerator: 7, denominator: 7 },
        },
      },
      remediation: {
        cases: 7,
        passed: 7,
        metrics: {
          questionTarget: { numerator: 19, denominator: 19 },
          completeness: { numerator: 2, denominator: 2 },
        },
      },
    });
  });

  it("runs the supplier interview to explicit closure while preserving the gap and both accounts", async () => {
    const result = await supplierInterview();
    expect(result).toMatchObject({
      claimCount: 8,
      finalCoverage: 95,
      modelInvocations: 3,
      rules: [{ sourceTurnIds: ["turn:synthetic-2"] }],
      openGaps: [{ dimensionId: "ownership", status: "open" }],
      potentialContradictions: [{ resolutionStatus: "open" }],
      closure: { kind: "close", reason: "caller_stop" },
    });
    expect(result.turns[1]?.question?.speech).toBe(
      "Who checks when emergency approval expires?",
    );
  });
});
