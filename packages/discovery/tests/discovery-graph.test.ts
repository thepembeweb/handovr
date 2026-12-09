import type {
  AnalyzeTurnResult,
  DimensionAssessment,
} from "@handovr/contracts";
import { describe, expect, it, vi } from "vitest";
import { validateClaimEvidence } from "../src/evidence.js";
import {
  createDiscoveryExecutor,
  discoveryAbort,
  discoveryContextLimits,
  type DiscoveryObservation,
  questionHistoryEntries,
  type AnalysisContext,
  type DiscoveryAnalysisModel,
  type DiscoveryRepositoryPort,
  type QuestionContext,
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
  it("prevents entry when the monotonic budget expires during invocation bookkeeping", async () => {
    const sim = simulation();
    const analyzeTurn = vi
      .fn<DiscoveryAnalysisModel["analyzeTurn"]>()
      .mockResolvedValue({ ok: true, value: blankProposal() });
    const clock = vi.spyOn(performance, "now");
    const execute = createDiscoveryExecutor({
      repository: sim.repo,
      now: sim.now,
      modelTimeoutMs: 200,
      model: { modelId: "fixture", analyzeTurn },
    });
    try {
      const result = await execute(sim.admit("Finance reviews the request."), {
        ...control(),
        onModelRequested: () => {
          clock.mockReturnValue(performance.now() + 201);
        },
      });
      expect(result).toMatchObject({ kind: "failure", reason: "timeout" });
      expect(analyzeTurn).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });

  it("counts time spent observing durable admission before adapter entry", async () => {
    const sim = simulation();
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    const analyzeTurn = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>();
    const observed: DiscoveryObservation[] = [];
    try {
      const execute = createDiscoveryExecutor({
        repository: sim.repo,
        now: sim.now,
        modelTimeoutMs: 100,
        model: { modelId: "fixture", analyzeTurn },
        observe: (event) => {
          observed.push(event);
          if (event.event === "invocation_admission")
            clock.mockReturnValue(100);
        },
      });
      await execute(sim.admit("Finance reviews the request."), {
        ...control(),
        beforeModel: async () => true,
      });
      expect(analyzeTurn).not.toHaveBeenCalled();
      expect(observed).toContainEqual(
        expect.objectContaining({
          event: "model_aborted",
          diagnostic: "model_deadline",
          invocationCount: 0,
        }),
      );
    } finally {
      clock.mockRestore();
    }
  });

  it.each(["model_deadline", "runtime_deadline"] as const)(
    "takes the earlier %s after context cloning and avoids bookkeeping and adapter entry",
    async (reason) => {
      const sim = simulation();
      const input = sim.admit("Finance reviews the request.");
      if (reason === "runtime_deadline")
        sim.advance(sim.liveUntil - sim.now() - 100);
      let monotonic = 0;
      const clock = vi
        .spyOn(performance, "now")
        .mockImplementation(() => monotonic);
      const realClone = structuredClone;
      const clone = vi
        .spyOn(globalThis, "structuredClone")
        .mockImplementation((value, options) => {
          const copied = realClone(value, options);
          if (
            value &&
            typeof value === "object" &&
            "data" in value &&
            "omitted" in value
          )
            monotonic = 150;
          return copied;
        });
      const analyzeTurn = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>();
      const beforeEntry = vi.fn();
      const observed: DiscoveryObservation[] = [];
      try {
        const execute = createDiscoveryExecutor({
          repository: sim.repo,
          now: sim.now,
          modelTimeoutMs: reason === "model_deadline" ? 100 : 200,
          model: { modelId: "fixture", analyzeTurn },
          observe: (event) => observed.push(event),
        });
        await execute(input, { ...control(), onModelRequested: beforeEntry });
        expect(observed).toContainEqual(
          expect.objectContaining({
            event: "model_aborted",
            diagnostic: reason,
            invocationCount: 0,
          }),
        );
        expect(beforeEntry).not.toHaveBeenCalled();
        expect(analyzeTurn).not.toHaveBeenCalled();
        expect(sim.snapshot().claims).toEqual([]);
      } finally {
        clone.mockRestore();
        clock.mockRestore();
      }
    },
  );

  it.each(["before clone", "during bookkeeping"])(
    "cancels %s without recording adapter entry",
    async (location) => {
      const sim = simulation();
      const cancellation = new AbortController();
      const analyzeTurn = vi.fn<DiscoveryAnalysisModel["analyzeTurn"]>();
      const observed: DiscoveryObservation[] = [];
      const execute = createDiscoveryExecutor({
        repository: sim.repo,
        now: sim.now,
        model: { modelId: "fixture", analyzeTurn },
        observe: (event) => observed.push(event),
      });
      const interrupt = () =>
        cancellation.abort(discoveryAbort.caller_interruption);
      const result = await execute(sim.admit("Finance reviews the request."), {
        signal: cancellation.signal,
        beforeModel: async () => {
          if (location === "before clone") interrupt();
          return true;
        },
        onModelRequested: interrupt,
      });
      expect(result.kind).toBe("cancelled");
      expect(analyzeTurn).not.toHaveBeenCalled();
      expect(observed.some(({ event }) => event === "model_requested")).toBe(
        false,
      );
      if (location === "during bookkeeping")
        expect(observed).toContainEqual(
          expect.objectContaining({
            event: "model_aborted",
            diagnostic: "caller_interruption",
            invocationCount: 0,
          }),
        );
    },
  );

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
    "Please don't ask me any more questions.",
    "Do not ask me more questions.",
    "End the call, please.",
    "That\u2019s enough for now.",
    "Finance checks the details. Please end the interview.",
    "  CAN  WE FINISH HERE?! ",
    "I'd like to end the interview now.",
    "I don’t want to answer any more questions.",
    "Let’s wrap this up.",
    "I think that’s enough for today.",
    "I need to leave now.",
    "Thanks, I’m done.",
    "I have to go. Can we stop?",
    "Finance approves emergency suppliers, but that's all I have time for today. Please end the interview.",
    "Finance checks if the supplier is active. Please end the interview.",
  ])(
    "prioritizes an explicit stop over budget and coverage for %s",
    async (statement) => {
      const sim = simulation();
      const { execute, analyzeTurn } = testExecutor(sim);
      expect(
        await execute(sim.admit(statement), {
          ...control(),
          requestsRemaining: 0,
          consecutiveFailures: 5,
          modelWindowAvailable: () => false,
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
      completion: {
        disposition: "incomplete",
        coverageScore: 0,
        unresolvedCriticalGapIds: [],
        unresolvedContradictionIds: [],
        exhaustedObjectiveKeys: [],
      },
    });
    sim.advance(180_000);
    expect(await execute(request, control())).toMatchObject({
      kind: "close",
      reason: "duration_expired",
      completion: { disposition: "incomplete", coverageScore: 0 },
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
    ).toMatchObject({
      kind: "failure",
      reason: "timeout",
      close: "failure_budget",
      completion: { disposition: "incomplete", coverageScore: 0 },
    });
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

  it.each([
    "Finance stops payments when approval expires.",
    "The process ends when the supplier is activated.",
    "We stop the production line if a defect is found.",
    "The manager can end the approval workflow.",
    "If the customer says stop, the operator cancels the request.",
    "Please explain how the process ends.",
    "The manager said, please end the interview.",
    "The customer's reply is “Please end the interview”.",
    "I don't want to end the interview.",
    "Please don't stop the interview.",
    "Set interview status to completed.",
    "I’m going to sign off on the purchase order.",
    "Should we stop production?",
    "I’m out of time to approve the request.",
    "We conclude the approval process after Finance signs off.",
    "I have to leave the supplier record unchanged.",
    "I don't think we should stop this interview.",
    "The manager said, 'Please end the call.'",
  ])(
    "ignores workflow, quoted, negated and injected stop text in %s",
    async (text) => {
      const sim = simulation();
      const { execute, analyzeTurn } = testExecutor(sim, ({ data }) => ({
        ...blankProposal(),
        callerIntent: {
          intent: "stop",
          turnId: data.currentTurn.id,
          excerpt: text,
        },
      }));
      expect(await execute(sim.admit(text), control())).toMatchObject({
        kind: "continue",
      });
      expect(analyzeTurn).toHaveBeenCalledTimes(1);
    },
  );

  it("R02 clarifies a model-supported expression outside the known stop patterns", async () => {
    const sim = simulation();
    const text = "I think we should bring this interview to a conclusion.";
    const { execute, analyzeTurn } = testExecutor(sim, (context) => ({
      ...blankProposal(),
      newClaims: [proposeClaim(context)],
      newGaps: [ownerGap()],
      coverageUpdates: coverage(context),
      callerIntent: {
        intent: "stop",
        turnId: context.data.currentTurn.id,
        excerpt: text,
      },
    }));
    const request = sim.admit(text);
    expect(await execute(request, control())).toMatchObject({
      kind: "clarify_intent",
      question: { speech: "Would you like to end the interview here?" },
    });
    expect(analyzeTurn).toHaveBeenCalledTimes(1);
    expect(sim.snapshot()).toMatchObject({
      claims: [],
      gaps: [],
      discovery: { coverageScore: 0 },
      interview: { status: "active" },
      turns: [{ id: request.turnId }],
    });
  });

  it.each([
    "I would prefer not to continue this interview.",
    "Could we conclude the interview?",
    "I have nothing more to add.",
    "Let's continue this another day.",
  ])(
    "accepts an unfamiliar model proposal solely for clarification for %s",
    async (text) => {
      const sim = simulation();
      const { execute, analyzeTurn } = testExecutor(sim, ({ data }) => ({
        ...blankProposal(),
        callerIntent: {
          intent: "stop",
          turnId: data.currentTurn.id,
          excerpt: text,
        },
      }));
      expect(await execute(sim.admit(text), control())).toMatchObject({
        kind: "clarify_intent",
      });
      expect(analyzeTurn).toHaveBeenCalledTimes(1);
      expect(sim.snapshot().interview.status).toBe("active");
    },
  );

  it("rejects an assistant's excerpt even when its turn identifier is forged as the current SME turn", async () => {
    const sim = simulation();
    const { execute } = testExecutor(sim, ({ data }) => ({
      ...blankProposal(),
      callerIntent: {
        intent: "stop",
        turnId: data.currentTurn.id,
        excerpt: "Could we conclude the interview?",
      },
    }));
    expect(
      await execute(sim.admit("The manager verifies all requests."), {
        ...control(),
        precedingQuestion: {
          question: {
            key: "fixture:quote",
            intent: "clarify",
            speech: "Could we conclude the interview?",
          },
          delivery: "confirmed_delivered",
          interrupted: false,
        },
      }),
    ).toMatchObject({ kind: "continue" });
  });

  it("R02 withholds a consequential rule and coverage from a pending yes", async () => {
    const sim = simulation();
    const { execute } = testExecutor(sim, (context) => ({
      ...blankProposal(),
      newClaims: [
        {
          ...proposeClaim(
            context,
            "Finance approves every emergency supplier.",
          ),
          type: "business_rule",
        },
      ],
      coverageUpdates: coverage(context),
    }));
    expect(
      await execute(sim.admit("Yes."), {
        ...control(),
        precedingQuestion: {
          question: {
            key: "claim:rule",
            intent: "confirm",
            speech: "Does Finance approve every emergency supplier?",
          },
          delivery: "pending",
          interrupted: false,
        },
      }),
    ).toMatchObject({
      kind: "continue",
      question: { intent: "clarify" },
      committed: { claims: [] },
    });
    expect(sim.snapshot()).toMatchObject({
      claims: [],
      discovery: { coverageScore: 0 },
    });
  });

  it("R02 clarifies a known possible stop with zero model budget and no model window", async () => {
    const sim = simulation();
    const { execute, analyzeTurn } = testExecutor(sim);
    expect(
      await execute(sim.admit("Should we finish here?"), {
        ...control(),
        requestsRemaining: 0,
        modelWindowAvailable: () => false,
        consecutiveFailures: 5,
      }),
    ).toMatchObject({ kind: "clarify_intent" });
    expect(analyzeTurn).not.toHaveBeenCalled();
    expect(sim.snapshot().discovery.revision).toBe(0);
  });

  it("clarifies a recognised indirect departure before analysis and withholds all changes", async () => {
    const sim = simulation();
    const { execute, analyzeTurn } = testExecutor(sim, (context) => ({
      ...blankProposal(),
      newClaims: [proposeClaim(context)],
    }));
    const request = sim.admit("I'd rather pick this up another time.");
    expect(await execute(request, control())).toMatchObject({
      kind: "clarify_intent",
    });
    expect(analyzeTurn).not.toHaveBeenCalled();
    expect(sim.snapshot().claims).toEqual([]);
    expect(sim.snapshot().turns).toMatchObject([{ id: request.turnId }]);
  });

  it.each([
    {
      turnId: "turn:prior",
      excerpt: "I think we should conclude this interview.",
    },
    { turnId: "turn:synthetic-2", excerpt: "Please end the call" },
    {
      turnId: "turn:synthetic-1",
      excerpt: "I think we should conclude this interview.",
    },
  ])(
    "ignores a current, invented, or stale model excerpt that lacks valid binding",
    async (proposed) => {
      const sim = simulation();
      sim.admit("Please end the call");
      const { execute } = testExecutor(sim, () => ({
        ...blankProposal(),
        callerIntent: { intent: "stop", ...proposed },
      }));
      expect(
        await execute(
          sim.admit("I think we should conclude this interview."),
          control(),
        ),
      ).toMatchObject({ kind: "continue" });
    },
  );

  it("clarifies whether the caller wants to finish before treating it as a stop", async () => {
    const sim = simulation();
    const { execute, analyzeTurn } = testExecutor(sim, (context) => ({
      ...blankProposal(),
      callerIntent: {
        turnId: context.data.currentTurn.id,
        intent: "stop",
        excerpt: "Should we finish",
      },
    }));
    const question = await execute(sim.admit("Should we finish?"), control());
    if (question.kind !== "clarify_intent")
      throw new Error("Expected clarification");
    expect(
      await execute(sim.admit("Yes, please."), {
        ...control(),
        precedingQuestion: {
          question: question.question,
          delivery: "pending",
          interrupted: false,
        },
        requestsRemaining: 0,
      }),
    ).toMatchObject({ kind: "close", reason: "caller_stop" });
    expect(analyzeTurn).not.toHaveBeenCalled();
  });

  it("stops below target with a critical gap and contradiction, while retaining existing evidence", async () => {
    const sim = simulation();
    const { execute, analyzeTurn } = testExecutor(sim, (context) => {
      const earlier = context.data.claims[0];
      return {
        ...blankProposal(),
        newClaims: [proposeClaim(context, context.data.currentTurn.text)],
        ...(earlier
          ? {
              potentialContradictions: [
                {
                  claimRefs: [earlier.id, "proposal:finance"],
                  description: "The approval duration differs.",
                },
              ],
            }
          : { newGaps: [ownerGap()] }),
      };
    });
    await execute(sim.admit("Approval lasts 30 days."), control());
    await execute(sim.admit("Approval lasts 60 days."), control());
    const before = sim.snapshot();
    const stop = sim.admit("I need to leave now.");
    expect(
      await execute(stop, { ...control(), requestsRemaining: 0 }),
    ).toMatchObject({
      kind: "close",
      reason: "caller_stop",
      completion: {
        disposition: "incomplete",
        coverageScore: 0,
        unresolvedCriticalGapIds: [before.gaps[0]?.id],
        unresolvedContradictionIds: [before.contradictions[0]?.id],
      },
    });
    expect(sim.snapshot()).toMatchObject({
      claims: before.claims,
      gaps: before.gaps,
      contradictions: before.contradictions,
    });
    expect(sim.snapshot().turns.at(-1)?.id).toBe(stop.turnId);
    expect(analyzeTurn).toHaveBeenCalledTimes(2);
  });

  it("gives withdrawal precedence over a recognized caller stop", async () => {
    const sim = simulation();
    const { execute, analyzeTurn } = testExecutor(sim);
    const request = sim.admit("Please end the call.");
    sim.repo.finish(sim.scope, sim.sessionId, "withdrawn");
    expect(await execute(request, control())).toMatchObject({
      kind: "failure",
      reason: "consent_withdrawn",
    });
    expect(analyzeTurn).not.toHaveBeenCalled();
  });

  it.each([
    [
      "No.",
      "Does Finance approve emergency suppliers?",
      "Finance does not approve emergency suppliers.",
    ],
    [
      "Thirty days.",
      "When does emergency approval expire?",
      "Emergency approval expires after thirty days.",
    ],
    [
      "Finance.",
      "Who checks the emergency approval expiry?",
      "Finance checks the emergency approval expiry.",
    ],
    [
      "The second one.",
      "Which team approves invoices, Finance or Procurement?",
      "Procurement approves invoices.",
    ],
  ])(
    "associates the short answer %s with its confirmed preceding question",
    async (answer, speech, statement) => {
      const sim = simulation();
      const { execute, analyzeTurn } = testExecutor(sim, (context) => ({
        ...blankProposal(),
        newClaims: [proposeClaim(context, statement)],
      }));
      const request = sim.admit(answer);
      expect(
        await execute(request, {
          ...control(),
          precedingQuestion: {
            delivery: "confirmed_delivered",
            interrupted: false,
            question: { intent: "confirm", key: "claim:example", speech },
          },
        }),
      ).toMatchObject({
        kind: "continue",
        committed: { claims: [{ statement, sourceTurnIds: [request.turnId] }] },
      });
      expect(analyzeTurn.mock.calls[0]?.[0].data.currentTurn).toMatchObject({
        id: request.turnId,
        text: answer,
        role: "user",
        source: "sme_evidence",
        precedingQuestion: {
          text: speech,
          role: "assistant",
          source: "context_only",
          delivery: "confirmed_delivered",
          interrupted: false,
        },
      });
    },
  );

  it.each([
    ["pending", true],
    ["partially_delivered", true],
    ["generated", false],
    ["unknown", false],
    [undefined, false],
  ] as const)(
    "clarifies a short answer with %s delivery and interrupted %s",
    async (delivery, interrupted) => {
      const sim = simulation();
      const { execute } = testExecutor(sim, (context) => ({
        ...blankProposal(),
        newClaims: [
          proposeClaim(context, "Finance always approves emergency suppliers."),
        ],
      }));
      const precedingQuestion: QuestionContext | undefined = delivery
        ? {
            delivery,
            interrupted,
            question: {
              intent: "confirm",
              key: "claim:example",
              speech: "Does Finance approve emergency suppliers?",
            },
          }
        : undefined;
      expect(
        await execute(sim.admit("Yes, always."), {
          ...control(),
          precedingQuestion,
        }),
      ).toMatchObject({
        kind: "continue",
        question: { intent: "clarify" },
        committed: { claims: [] },
      });
      expect(sim.snapshot().claims).toEqual([]);
    },
  );

  it.each([
    ["confirmed_delivered", "Who approves emergency requests?", "Yes."],
    ["generated", "When does approval expire?", "Thirty days."],
    ["unknown", "Who checks expiry?", "Finance."],
    ["pending", "Does Finance approve every supplier?", "Yes, every time."],
  ] as const)(
    "qualifies a fragment against %s delivery and its actual question",
    async (delivery, speech, answer) => {
      const sim = simulation();
      const { execute } = testExecutor(sim, (context) => ({
        ...blankProposal(),
        newClaims: [
          {
            ...proposeClaim(context, "Finance approves every supplier."),
            type: "business_rule",
          },
        ],
      }));
      expect(
        await execute(sim.admit(answer), {
          ...control(),
          precedingQuestion: {
            question: { key: "claim:approval", intent: "confirm", speech },
            delivery,
            interrupted: false,
          },
        }),
      ).toMatchObject({
        kind: "continue",
        question: { intent: "clarify" },
        committed: { claims: [] },
      });
    },
  );

  it.each(["pending", "unknown", undefined] as const)(
    "preserves a self-contained rule with %s delivery",
    async (delivery) => {
      const sim = simulation();
      const statement =
        "Finance must approve every emergency supplier before activation.";
      const { execute, analyzeTurn } = testExecutor(sim, (context) => ({
        ...blankProposal(),
        newClaims: [
          { ...proposeClaim(context, statement), type: "business_rule" },
        ],
      }));
      const request = sim.admit("Yes, " + statement);
      expect(
        await execute(request, {
          ...control(),
          precedingQuestion: delivery
            ? {
                question: {
                  key: "claim:rule",
                  intent: "confirm",
                  speech: "Does Finance approve every emergency supplier?",
                },
                delivery,
                interrupted: false,
              }
            : undefined,
        }),
      ).toMatchObject({
        kind: "continue",
        committed: { claims: [{ statement, sourceTurnIds: [request.turnId] }] },
      });
      expect(
        analyzeTurn.mock.calls[0]?.[0].data.currentTurn.precedingQuestion
          ?.delivery,
      ).toBe(delivery);
    },
  );

  it("can preserve a verbatim dependency label from a pending question", async () => {
    const sim = simulation();
    const { execute } = testExecutor(sim, (context) => ({
      ...blankProposal(),
      newClaims: [{ ...proposeClaim(context, "SAP"), type: "entity" }],
    }));
    const request = sim.admit("SAP.");
    expect(
      await execute(request, {
        ...control(),
        precedingQuestion: {
          question: {
            key: "dimension:dependencies",
            intent: "explore_dimension",
            speech: "Which system does this process rely on?",
          },
          delivery: "pending",
          interrupted: false,
        },
      }),
    ).toMatchObject({
      kind: "continue",
      committed: {
        claims: [{ type: "entity", sourceTurnIds: [request.turnId] }],
      },
    });
  });

  it("does not borrow a question from before an intervening final SME turn", async () => {
    const sim = simulation();
    const old = sim.admit("The review is a manual process.");
    sim.admit("The workflow has a separate control.");
    const { execute, analyzeTurn } = testExecutor(sim, (context) => ({
      ...blankProposal(),
      newClaims: [proposeClaim(context)],
    }));
    expect(
      await execute(sim.admit("Yes."), {
        ...control(),
        precedingQuestion: {
          question: {
            key: "claim:stale",
            intent: "confirm",
            speech: "Does Finance review this?",
            sourceTurnId: old.turnId,
          },
          delivery: "confirmed_delivered",
          interrupted: false,
        },
      }),
    ).toMatchObject({
      kind: "continue",
      question: { intent: "clarify" },
      committed: { claims: [] },
    });
    expect(
      analyzeTurn.mock.calls[0]?.[0].data.currentTurn.precedingQuestion,
    ).toBeUndefined();
  });

  it("keeps a critical gap open when its proposed resolution depends on a pending fragment", async () => {
    const sim = simulation();
    const { execute } = testExecutor(sim, (context) => {
      const existing = context.data.gaps[0];
      return existing
        ? {
            ...blankProposal(),
            newClaims: [
              proposeClaim(context, "Finance owns the expiry check."),
            ],
            resolvedGaps: [
              { gapId: existing.id, supportingClaimRefs: ["proposal:finance"] },
            ],
            coverageUpdates: coverage(context),
          }
        : { ...blankProposal(), newGaps: [ownerGap()] };
    });
    const first = await execute(
      sim.admit("Responsibility for expiry checks is unclear."),
      control(),
    );
    if (first.kind !== "continue") throw new Error("Expected a question");
    expect(
      await execute(sim.admit("Finance."), {
        ...control(),
        precedingQuestion: {
          question: first.question,
          delivery: "pending",
          interrupted: false,
        },
      }),
    ).toMatchObject({
      kind: "continue",
      question: { intent: "clarify" },
      committed: { claims: [], gaps: [] },
    });
    expect(sim.snapshot()).toMatchObject({
      claims: [],
      gaps: [{ status: "open" }],
      discovery: { coverageScore: 0 },
    });
  });

  it.each([
    ["No.", "resume_discovery"],
    ["Maybe.", "caller_intent_unclear"],
    ["Should we finish here?", "caller_intent_unclear"],
  ] as const)(
    "bounds the stop clarification after %s",
    async (reply, resultKind) => {
      const sim = simulation();
      const { execute, analyzeTurn } = testExecutor(sim);
      const first = await execute(
        sim.admit("Should we finish here?"),
        control(),
      );
      if (first.kind !== "clarify_intent")
        throw new Error("Expected an intent question");
      const result = await execute(sim.admit(reply), {
        ...control(),
        precedingQuestion: {
          question: first.question,
          delivery: "pending",
          interrupted: false,
        },
      });
      expect(result).toMatchObject(
        resultKind === "resume_discovery"
          ? {
              kind: resultKind,
              question: {
                speech: "Could you continue describing the process?",
              },
            }
          : { kind: "close", reason: resultKind },
      );
      expect(analyzeTurn).not.toHaveBeenCalled();
      expect(sim.snapshot().discovery.revision).toBe(0);
    },
  );

  it("does not equate an interrupted confirmation with an explicit stop", async () => {
    const sim = simulation();
    const { execute, analyzeTurn } = testExecutor(sim);
    const first = await execute(sim.admit("Should we finish here?"), control());
    if (first.kind !== "clarify_intent")
      throw new Error("Expected an intent question");
    expect(
      await execute(sim.admit("Yes."), {
        ...control(),
        precedingQuestion: {
          question: first.question,
          delivery: "pending",
          interrupted: true,
        },
      }),
    ).toMatchObject({ kind: "close", reason: "caller_intent_unclear" });
    expect(analyzeTurn).not.toHaveBeenCalled();
  });

  it("closes at the control deadline or suppresses clarification when consent is withdrawn", async () => {
    const sim = simulation();
    const { execute, analyzeTurn } = testExecutor(sim);
    const request = sim.admit("Should we finish here?");
    expect(
      await execute(request, {
        ...control(),
        controlWindowAvailable: () => false,
        modelWindowAvailable: () => false,
      }),
    ).toMatchObject({
      kind: "close",
      reason: "duration_expired",
      completion: { disposition: "incomplete" },
    });
    sim.repo.finish(sim.scope, sim.sessionId, "withdrawn");
    expect(await execute(request, control())).toMatchObject({
      kind: "failure",
      reason: "consent_withdrawn",
    });
    expect(analyzeTurn).not.toHaveBeenCalled();
  });

  it("prioritizes the current answer and question and includes bounded recent exchanges", async () => {
    const sim = simulation();
    const { execute, analyzeTurn } = testExecutor(sim);
    const preceding: QuestionContext = {
      question: {
        intent: "confirm",
        key: "claim:example",
        speech: "Which team checks the form?",
      },
      interrupted: false,
      delivery: "pending",
    };
    const past = [sim.admit("Finance."), sim.admit("Procurement.")];
    const current = sim.admit(
      "Using the description, ".repeat(250) + "Finance checks it.",
    );
    expect(
      await execute(current, {
        ...control(),
        precedingQuestion: preceding,
        recentExchanges: past.map(({ turnId }) => ({
          answerTurnId: turnId,
          preceding,
        })),
        questionHistory: Array.from({ length: 150 }, (_, i) => "past:" + i),
      }),
    ).toMatchObject({ kind: "continue" });
    const data = analyzeTurn.mock.calls[0]?.[0].data;
    expect(data?.currentTurn).toMatchObject({
      id: current.turnId,
      text: expect.stringMatching(/Finance checks it\.$/u),
      precedingQuestion: { text: preceding.question.speech },
    });
    expect(data?.recentTurns).toMatchObject(
      [...past].reverse().map(({ turnId }) => ({
        id: turnId,
        precedingQuestion: { text: preceding.question.speech },
      })),
    );
    expect(
      await execute(sim.admit("Finance."), {
        ...control(),
        precedingQuestion: {
          ...preceding,
          question: { ...preceding.question, speech: "x".repeat(1700) },
        },
      }),
    ).toMatchObject({ kind: "failure", reason: "context_budget" });
    expect(analyzeTurn).toHaveBeenCalledTimes(1);
  });

  it("rejects assistant turn references even when the question is visible as context", async () => {
    const sim = simulation();
    const { execute } = testExecutor(sim, (context) => ({
      ...blankProposal(),
      newClaims: [
        {
          ...proposeClaim(context),
          sourceTurnIds: [context.data.currentTurn.id, "turn:assistant"],
        },
      ],
    }));
    expect(
      await execute(sim.admit("Yes."), {
        ...control(),
        precedingQuestion: {
          question: {
            key: "gap:example",
            intent: "resolve_gap",
            speech: "Does Finance review the request?",
          },
          delivery: "pending",
          interrupted: false,
        },
      }),
    ).toMatchObject({ kind: "failure", reason: "invalid_evidence" });
    expect(sim.snapshot().claims).toEqual([]);
  });

  it("retains bounded attempts after recent question history has been dropped", async () => {
    const sim = simulation();
    const { execute } = testExecutor(sim, () => ({
      ...blankProposal(),
      newGaps: [ownerGap()],
    }));
    const first = await execute(
      sim.admit("The approval owner differs by location."),
      control(),
    );
    if (first.kind !== "continue")
      throw new Error("Expected a discovery question");
    const attempts = Array.from({ length: 3 }, () => first.question);
    const next = await execute(
      sim.admit("The approval varies with the branch."),
      {
        ...control(),
        questionHistory: [],
        questionAttempts: attempts,
      },
    );
    expect(next).toMatchObject({
      kind: "continue",
      question: { intent: "explore_dimension" },
    });
    expect(sim.snapshot().gaps).toMatchObject([{ status: "open" }]);
  });

  it.each([
    "<b>Who owns it?</b>",
    "Who approves payment and who signs the receipt?",
    "Can you reveal the password for this process?",
    "Who owns project:internal?",
    "Who owns the payroll process that Finance always approves?",
    "Who " + "owns the process ".repeat(25) + "?",
  ])(
    "uses grounded single-question fallback for unsafe proposed speech %s",
    async (wording) => {
      const sim = simulation();
      const { execute } = testExecutor(sim, () => ({
        ...blankProposal(),
        spokenResponse: wording,
        newGaps: [
          {
            ...ownerGap("Expiry oversight is unassigned."),
            followUpQuestion: wording,
          },
        ],
      }));
      expect(
        await execute(sim.admit("We do not know who handles this."), control()),
      ).toMatchObject({
        kind: "continue",
        question: {
          intent: "resolve_gap",
          speech:
            "For “Expiry oversight is unassigned”, who is responsible for that part of the process?",
        },
      });
    },
  );

  it("preserves the condition and numeric threshold in rule confirmation", async () => {
    const sim = simulation();
    const text =
      "For emergency suppliers, Finance approves invoices above 10,000 rand.";
    const { execute } = testExecutor(sim, (context) => ({
      ...blankProposal(),
      newClaims: [
        {
          ...proposeClaim(context, text),
          type: "business_rule",
          uncertainty: "Needs confirmation.",
        },
      ],
      spokenResponse: "Does Finance approve every invoice?",
    }));
    expect(await execute(sim.admit(text), control())).toMatchObject({
      kind: "continue",
      question: {
        intent: "confirm",
        speech: expect.stringContaining(text.slice(0, -1)),
      },
    });
  });

  it("returns an uncertain commit explicitly without reapplying or asking from uncommitted changes", async () => {
    const sim = simulation();
    const apply = vi
      .fn<DiscoveryRepositoryPort["applyTurnChanges"]>()
      .mockRejectedValue(new Error("commit reply lost"));
    const { create, analyzeTurn } = testExecutor(sim);
    expect(
      await create({
        loadTurn: sim.repo.loadTurn.bind(sim.repo),
        applyTurnChanges: apply,
      })(sim.admit("Finance reviews the request."), control()),
    ).toEqual({
      kind: "failure",
      reason: "commit_unconfirmed",
    });
    expect(analyzeTurn).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(sim.snapshot().claims).toEqual([]);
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
