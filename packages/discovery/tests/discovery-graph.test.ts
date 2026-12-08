import type {
  AnalyzeTurnResult,
  DimensionAssessment,
} from "@handovr/contracts";
import { describe, expect, it, vi } from "vitest";
import { validateClaimEvidence } from "../src/evidence.js";
import {
  createDiscoveryExecutor,
  discoveryContextLimits,
  questionHistoryEntries,
  type AnalysisContext,
  type DiscoveryAnalysisModel,
  type DiscoveryRepositoryPort,
} from "../src/runtime.js";
import { businessProcessDiscoveryProfile } from "../src/profile.js";
import {
  prepareValidatedTurnChanges,
  type ValidatedTurnApplication,
} from "../src/turn-application.js";
import { blankProposal } from "./evaluation/scripted-model.js";
import { simulation } from "./evaluation/simulation.js";

const control = () => ({ signal: new AbortController().signal });
type Sim = ReturnType<typeof simulation>;

function testExecutor(
  sim: Sim,
  script: (context: AnalysisContext) => AnalyzeTurnResult = blankProposal,
) {
  const events: string[] = [];
  const analyzeTurn = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>(
    async (context) => ({ ok: true, value: script(context) }),
  );
  const create = (repository: DiscoveryRepositoryPort = sim.repo) =>
    createDiscoveryExecutor({
      repository,
      model: { modelId: "fixture", analyzeTurn },
      now: sim.now,
      generateId: sim.generateId,
      observe: (event) => events.push(event.event),
    });
  return { execute: create(), create, analyzeTurn, events };
}

function proposeClaim(
  context: AnalysisContext,
  text = "Finance reviews the request.",
) {
  return {
    proposalRef: "proposal:finance",
    type: "process_step" as const,
    statement: text,
    sourceTurnIds: [context.data.currentTurn.id],
    confidence: 0.99,
  };
}

const ownerGap = (description = "Process ownership is unclear.") => ({
  dimensionId: "ownership" as const,
  description,
  followUpQuestion: "Who owns the process?",
  suggestedPriority: "critical" as const,
  relatedClaimRefs: [],
});

function coverage(
  context: AnalysisContext,
  state: DimensionAssessment["state"] = "addressed",
) {
  return businessProcessDiscoveryProfile.dimensions.map((dimension) => ({
    dimensionId: dimension.id,
    state,
    evidenceTurnIds: [context.data.currentTurn.id],
    ...(state === "not_applicable"
      ? { reason: "The SME explicitly excluded this dimension." }
      : {}),
  }));
}

describe("bounded discovery graph", () => {
  it("loads authority, calls the model once, commits drafts, then selects a single question and replays without speech", async () => {
    const sim = simulation();
    const { execute, analyzeTurn, events } = testExecutor(sim, (context) => ({
      ...blankProposal(),
      newClaims: [proposeClaim(context)],
      coverageUpdates: [coverage(context)[0]!],
    }));
    const request = sim.admit("Finance reviews the request.");
    const result = await execute(request, control());
    expect(result).toMatchObject({
      kind: "continue",
      question: {
        intent: "explore_dimension",
        speech: expect.stringMatching(/^[^?]+\?$/u),
      },
      committed: {
        claims: [
          {
            reviewStatus: "draft",
            revision: 0,
            sourceTurnIds: [request.turnId],
          },
        ],
      },
    });
    expect(events).toEqual([
      "turn_received",
      "authority_loaded",
      "context_built",
      "model_requested",
      "model_responded",
      "proposal_checked",
      "application_issued",
      "application_committed",
      "question_selected",
      "turn_finished",
    ]);
    expect((await execute(request, control())).kind).toBe("replay");
    expect(analyzeTurn).toHaveBeenCalledTimes(1);
    const snapshot = sim.snapshot();
    expect(snapshot.claims).toHaveLength(1);
    expect(snapshot.discovery.coverageScore).toBe(5);
    expect(() =>
      validateClaimEvidence(snapshot.claims[0]!, [...snapshot.turns], 0),
    ).not.toThrow();
  });

  it.each([
    "Please stop the interview.",
    "End the call, please.",
    "That\u2019s enough for now.",
    "Finance checks the details. Please end the interview.",
  ])(
    "prioritizes an explicit stop over budget and coverage for %s",
    async (statement) => {
      const sim = simulation();
      const { execute, analyzeTurn } = testExecutor(sim);
      expect(
        await execute(sim.admit(statement), {
          ...control(),
          requestsRemaining: 0,
        }),
      ).toMatchObject({
        kind: "close",
        reason: "caller_stop",
      });
      expect(analyzeTurn).not.toHaveBeenCalled();
    },
  );

  it("keeps domain language about stopping work separate from caller termination", async () => {
    const sim = simulation();
    const { execute, analyzeTurn } = testExecutor(sim);
    expect(
      (
        await execute(
          sim.admit("Please stop the payment when the invoice is missing."),
          control(),
        )
      ).kind,
    ).toBe("continue");
    expect(analyzeTurn).toHaveBeenCalledTimes(1);
  });

  it("ends at the request budget or session deadline without spending a request", async () => {
    const sim = simulation();
    const { execute, analyzeTurn } = testExecutor(sim);
    const request = sim.admit("Finance reviews the request.");
    expect(
      await execute(request, { ...control(), requestsRemaining: 0 }),
    ).toEqual({
      kind: "close",
      reason: "request_budget",
    });
    sim.advance(180_000);
    expect(await execute(request, control())).toEqual({
      kind: "close",
      reason: "duration_expired",
    });
    expect(analyzeTurn).not.toHaveBeenCalled();
  });

  it("accepts model suggestions of closure only when deterministic completion allows it", async () => {
    const sim = simulation();
    const { execute } = testExecutor(sim, () => ({
      ...blankProposal(),
      proposedNextAction: "close",
    }));
    const outcome = await execute(
      sim.admit("A requester submits the form."),
      control(),
    );
    expect(outcome).toMatchObject({
      kind: "continue",
      committed: { discovery: { coverageScore: 0 } },
    });
  });

  it.each([
    ["addressed", undefined, "close", 100],
    ["addressed", ownerGap(), "continue", 100],
    ["not_applicable", undefined, "close", undefined],
  ] as const)(
    "uses canonical %s coverage with unresolved gap %s",
    async (state, gap, kind, score) => {
      const sim = simulation();
      const { execute } = testExecutor(sim, (context) => ({
        ...blankProposal(),
        coverageUpdates: coverage(context, state),
        newGaps: gap ? [gap] : [],
      }));
      const result = await execute(
        sim.admit("Here is what applies to the synthetic process."),
        control(),
      );
      expect(result.kind).toBe(kind);
      if (result.kind === "close")
        expect(result.reason).toBe(
          score === undefined ? "questions_exhausted" : "coverage_target",
        );
      expect(sim.snapshot().discovery.coverageScore).toBe(score);
      if (gap)
        expect(result).toMatchObject({ question: { intent: "resolve_gap" } });
    },
  );

  it("rejects unsupported N/A and model scores while keeping the persisted turn", async () => {
    const sim = simulation();
    const { execute } = testExecutor(sim, (context) => ({
      ...blankProposal(),
      coverageUpdates: [
        {
          dimensionId: "inputs",
          state: "not_applicable",
          evidenceTurnIds: [context.data.currentTurn.id],
        },
      ],
    }));
    expect(
      await execute(sim.admit("The invoice is uploaded."), control()),
    ).toMatchObject({
      kind: "failure",
      reason: "invalid_output",
      question: { intent: "clarify" },
    });
    const untrusted = testExecutor(sim, () => ({
      ...blankProposal(),
      coverageScore: 100,
    }));
    expect(
      await untrusted.execute(sim.admit("A receipt is attached."), control()),
    ).toMatchObject({
      kind: "failure",
      reason: "invalid_output",
    });
    expect(sim.snapshot()).toMatchObject({
      claims: [],
      discovery: { revision: 0, coverageScore: 0 },
    });
    expect(sim.snapshot().turns).toHaveLength(2);
  });

  it("bounds older context and rejects an oversized current answer without trimming it", async () => {
    const sim = simulation();
    for (let i = 0; i < discoveryContextLimits.recentTurns + 2; i++)
      sim.admit("Repeated historical evidence.");
    const current = sim.admit(
      "Emergency approval lasts 30 days only if Finance approves.",
    );
    const { execute, analyzeTurn } = testExecutor(sim);
    await execute(current, control());
    expect(analyzeTurn.mock.calls[0]?.[0].data.recentTurns).toHaveLength(
      discoveryContextLimits.recentTurns,
    );
    expect(analyzeTurn.mock.calls[0]?.[0].data.currentTurn.text).toMatch(
      /only if Finance approves\.$/u,
    );
    expect(
      await execute(
        sim.admit("x".repeat(discoveryContextLimits.currentTurnBytes + 1)),
        control(),
      ),
    ).toMatchObject({ kind: "failure", reason: "context_budget" });
    expect(analyzeTurn).toHaveBeenCalledTimes(1);
  });

  it("times out a non-cooperating model and closes at the recoverable-failure budget without retry", async () => {
    const sim = simulation();
    const analyzeTurn = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>(
      () => new Promise(() => {}),
    );
    const execute = createDiscoveryExecutor({
      repository: sim.repo,
      now: sim.now,
      model: { modelId: "blocked", analyzeTurn },
      modelTimeoutMs: 15,
    });
    const first = await execute(sim.admit("The form is approved."), control());
    expect(first).toMatchObject({
      kind: "failure",
      reason: "timeout",
      question: { intent: "clarify" },
    });
    expect(
      await execute(sim.admit("Finance approves the form."), {
        ...control(),
        consecutiveFailures: 1,
      }),
    ).toEqual({ kind: "failure", reason: "timeout", close: "failure_budget" });
    expect(analyzeTurn).toHaveBeenCalledTimes(2);
    expect(sim.snapshot().claims).toHaveLength(0);
  });

  it.each(["rate_limit", "provider_unavailable"] as const)(
    "returns a specific %s outcome",
    async (category) => {
      const sim = simulation();
      const execute = createDiscoveryExecutor({
        repository: sim.repo,
        now: sim.now,
        model: {
          modelId: "fixture",
          analyzeTurn: async () => ({ ok: false, category }),
        },
      });
      expect(
        await execute(sim.admit("I review the request."), control()),
      ).toMatchObject({ kind: "failure", reason: category });
      expect(sim.snapshot().discovery.revision).toBe(0);
    },
  );

  it("cancels analysis and fences duplicate in-flight calls before a provider invocation", async () => {
    const sim = simulation();
    const controller = new AbortController();
    const analyzeTurn = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>(
      () => new Promise(() => {}),
    );
    const execute = createDiscoveryExecutor({
      repository: sim.repo,
      now: sim.now,
      model: { modelId: "fixture", analyzeTurn },
    });
    const request = sim.admit("Finance reviews the request.");
    const pending = execute(request, { signal: controller.signal });
    await vi.waitFor(() => expect(analyzeTurn).toHaveBeenCalledTimes(1));
    const duplicate = await execute(request, control());
    expect(duplicate).toEqual({ kind: "failure", reason: "revision_conflict" });
    controller.abort();
    expect(await pending).toEqual({ kind: "cancelled" });
    expect(sim.snapshot().discovery.revision).toBe(0);
    expect(analyzeTurn).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    "reports the actual commit outcome if cancelled at the commit boundary (%s)",
    async (committedFirst) => {
      const sim = simulation();
      const controller = new AbortController();
      const { create } = testExecutor(sim, (context) => ({
        ...blankProposal(),
        newClaims: [proposeClaim(context)],
      }));
      const execute = create({
        loadTurn: sim.repo.loadTurn.bind(sim.repo),
        async applyTurnChanges(command, request, signal) {
          if (!committedFirst) controller.abort();
          const result = await sim.repo.applyTurnChanges(
            command,
            request,
            signal,
          );
          if (committedFirst) controller.abort();
          return result;
        },
      });
      const result = await execute(sim.admit("Finance reviews the request."), {
        signal: controller.signal,
      });
      expect(result.kind).toBe("cancelled");
      expect("committed" in result).toBe(committedFirst);
      expect(sim.snapshot().claims).toHaveLength(committedFirst ? 1 : 0);
    },
  );

  it("loses authority when consent is revoked between analysis and commit", async () => {
    const sim = simulation();
    const { execute } = testExecutor(sim, (context) => {
      sim.repo.finish(sim.scope, sim.sessionId, "withdrawn");
      return { ...blankProposal(), newClaims: [proposeClaim(context)] };
    });
    expect(
      await execute(sim.admit("Finance reviews the request."), control()),
    ).toEqual({
      kind: "failure",
      reason: "consent_withdrawn",
    });
    expect(sim.snapshot().claims).toHaveLength(0);
  });
});

describe("discovery authority and proposal validation", () => {
  it("blocks unsigned scopes, unadmitted identities, stale revisions and closed interviews before analysis", async () => {
    const sim = simulation();
    const { execute, analyzeTurn } = testExecutor(sim);
    const request = sim.admit("Finance reviews the request.");
    for (const [change, reason] of [
      [{ projectId: "project:wrong" }, "scope_conflict"],
      [{ interviewId: "interview:wrong" }, "scope_conflict"],
      [{ idempotencyKey: "not-admitted" }, "authority_lost"],
      [{ sessionId: "wrong-session" }, "authority_lost"],
      [{ expectedInterviewRevision: 0 }, "revision_conflict"],
    ] as const)
      expect(await execute({ ...request, ...change }, control())).toEqual({
        kind: "failure",
        reason,
      });
    sim.repo.finish(sim.scope, sim.sessionId, "caller_stop");
    expect(await execute(request, control())).toEqual({
      kind: "failure",
      reason: "lifecycle_closed",
    });
    expect(analyzeTurn).not.toHaveBeenCalled();
  });

  it.each(["assistant", "partial", "preconsent"] as const)(
    "rejects %s evidence at admission",
    (kind) => {
      const sim = simulation(
        "admission",
        "Document a process.",
        kind !== "preconsent",
      );
      const input = sim.makeTurn("Private or incomplete evidence.");
      if (kind === "assistant") input.turn.role = "assistant";
      if (kind === "partial") input.turn.finalTranscript = false;
      expect(sim.repo.admitTurn(input).ok).toBe(false);
      expect(sim.snapshot().turns).toHaveLength(0);
    },
  );

  it("rejects pre-consent source timestamps at admission even when consent is currently granted", () => {
    const sim = simulation();
    const input = sim.makeTurn("This content predates consent.");
    input.turn.timestamp = new Date(sim.now() - 10_000).toISOString();
    expect(sim.repo.admitTurn(input)).toEqual({
      ok: false,
      code: "invalid_state",
    });
  });

  it("rejects references to existing evidence or claims outside the analysis view", async () => {
    const sim = simulation();
    for (const reason of [
      "invalid_evidence",
      "invalid_claim_reference",
    ] as const) {
      const { execute } = testExecutor(sim, (context) => ({
        ...blankProposal(),
        newClaims: [
          {
            ...proposeClaim(context),
            sourceTurnIds:
              reason === "invalid_evidence"
                ? ["turn:outside"]
                : [context.data.currentTurn.id],
          },
        ],
        confirmedClaimIds:
          reason === "invalid_claim_reference" ? ["claim:outside"] : [],
      }));
      expect(
        await execute(sim.admit("Finance reviews the request."), control()),
      ).toMatchObject({ kind: "failure", reason });
    }
    expect(sim.snapshot().claims).toHaveLength(0);
  });

  it("deduplicates normalized open gaps, suppresses repeated wording, and preserves unknown ownership", async () => {
    const sim = simulation();
    const { execute } = testExecutor(sim, () => ({
      ...blankProposal(),
      newGaps: [ownerGap(), ownerGap("  PROCESS  OWNERSHIP IS UNCLEAR! ")],
    }));
    const first = await execute(sim.admit("The owner is unclear."), control());
    if (first.kind !== "continue") throw new Error("Expected a question");
    const next = await execute(sim.admit("I don't know who owns it."), {
      ...control(),
      questionHistory: questionHistoryEntries(first.question),
    });
    expect(next).toMatchObject({
      kind: "continue",
      question: { intent: "explore_dimension" },
    });
    expect(sim.snapshot().gaps).toMatchObject([
      { status: "open", description: "Process ownership is unclear." },
    ]);
    expect(sim.snapshot().claims).toHaveLength(0);
  });

  it("rejects uncertain resolutions and duplicate claim references without partially applying their claims", async () => {
    const sim = simulation();
    await testExecutor(sim, () => ({
      ...blankProposal(),
      newGaps: [ownerGap()],
    })).execute(sim.admit("The owner is unclear."), control());
    const id = sim.snapshot().gaps[0]!.id;
    for (const duplicate of [false, true]) {
      const { execute } = testExecutor(sim, (context) => ({
        ...blankProposal(),
        newClaims: [
          {
            ...proposeClaim(context, "Finance might own the process."),
            uncertainty: "Unverified owner.",
          },
        ],
        resolvedGaps: [
          {
            gapId: id,
            supportingClaimRefs: duplicate
              ? ["proposal:finance", "proposal:finance"]
              : ["proposal:finance"],
          },
        ],
      }));
      expect(
        await execute(sim.admit("I think Finance might own it."), control()),
      ).toMatchObject({
        kind: "failure",
        reason: duplicate ? "invalid_claim_reference" : "invalid_evidence",
      });
    }
    expect(sim.snapshot().claims).toHaveLength(0);
    expect(sim.snapshot().gaps[0]?.status).toBe("open");
  });

  it("prioritizes clarification of critical rules and allows their supporting evidence to remain draft", async () => {
    const sim = simulation();
    const { execute } = testExecutor(sim, (context) => ({
      ...blankProposal(),
      newClaims: [
        {
          ...proposeClaim(context, "Finance might have to approve."),
          type: "business_rule",
          uncertainty: "Unconfirmed.",
        },
      ],
      newGaps: [{ ...ownerGap(), relatedClaimRefs: ["proposal:finance"] }],
    }));
    const result = await execute(
      sim.admit("I think Finance has to approve."),
      control(),
    );
    expect(result).toMatchObject({
      kind: "continue",
      question: { intent: "confirm" },
      committed: {
        claims: [{ reviewStatus: "draft", uncertainty: "Unconfirmed." }],
      },
    });
  });

  it("keeps both competing approval authorities and asks for clarification", async () => {
    const sim = simulation();
    const { execute } = testExecutor(sim, (context) => {
      const prior = context.data.claims[0];
      return {
        ...blankProposal(),
        newClaims: [
          {
            ...proposeClaim(context, context.data.currentTurn.text),
            type: "business_rule",
          },
        ],
        potentialContradictions: prior
          ? [
              {
                claimRefs: [prior.id, "proposal:finance"],
                description: "The approval authorities conflict.",
              },
            ]
          : [],
      };
    });
    await execute(sim.admit("Only Finance approves."), control());
    const result = await execute(
      sim.admit("Only Procurement approves the same request."),
      control(),
    );
    expect(result).toMatchObject({
      kind: "continue",
      question: { intent: "investigate_contradiction" },
    });
    const snapshot = sim.snapshot();
    expect(snapshot.claims).toHaveLength(2);
    expect(snapshot.contradictions).toMatchObject([
      {
        resolutionStatus: "open",
        claimIds: snapshot.claims.map((claim) => claim.id),
      },
    ]);
  });
});

describe("simulated repository application", () => {
  it("refuses reconstructed commands, concurrent stale changes and mismatched scope without mutation", async () => {
    const sim = simulation();
    const first = sim.admit("First evidence.");
    const second = sim.admit("Second evidence.");
    const signal = control().signal;
    const state1 = await sim.repo.loadTurn(first, signal);
    const state2 = await sim.repo.loadTurn(second, signal);
    if (!state1.ok || !state2.ok)
      throw new Error("Expected authoritative contexts");
    const command1 = prepareValidatedTurnChanges(
      blankProposal(),
      state1.value.context,
      {
        now: () => new Date(sim.now()).toISOString(),
        generateId: sim.generateId,
      },
    );
    const command2 = prepareValidatedTurnChanges(
      blankProposal(),
      state2.value.context,
      {
        now: () => new Date(sim.now()).toISOString(),
        generateId: sim.generateId,
      },
    );
    expect(
      await sim.repo.applyTurnChanges(
        {} as ValidatedTurnApplication,
        first,
        signal,
      ),
    ).toEqual({ ok: false, code: "invalid_state" });
    expect(
      sim.repo.inspect({ ...sim.scope, projectId: "project:another" }),
    ).toBeUndefined();
    expect(sim.snapshot().discovery.revision).toBe(0);
    const [committed, conflict] = await Promise.all([
      sim.repo.applyTurnChanges(command1, first, signal),
      sim.repo.applyTurnChanges(command2, second, signal),
    ]);
    expect(committed.ok).toBe(true);
    expect(conflict).toEqual({ ok: false, code: "revision_conflict" });
    expect(sim.snapshot().discovery.revision).toBe(1);
  });

  it("reserves an admission idempotency key for exactly one persisted SME identity", () => {
    const sim = simulation();
    const admitted = sim.makeTurn("First evidence.");
    expect(sim.repo.admitTurn(admitted).ok).toBe(true);
    expect(sim.repo.admitTurn(admitted).ok).toBe(true);
    expect(
      sim.repo.admitTurn({
        ...admitted,
        turn: { ...admitted.turn, text: "Changed evidence." },
      }),
    ).toEqual({ ok: false, code: "duplicate" });
    expect(sim.snapshot().turns).toHaveLength(1);
  });
});
