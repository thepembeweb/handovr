import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  legacyArtifactProfile,
  legacyOpenAiModel,
  lunaDiscoveryProfile,
  miniDiscoveryProfile,
  miniOpenAiModel,
  nanoDiscoveryProfile,
  nanoOpenAiModel,
} from "@handovr/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  diagnosticDeadlineMs,
  runDiscoveryDiagnostic,
  selectDiscoveryDiagnosticMode,
} from "../src/discovery/diagnostic.js";
import { businessProcessDiscoveryProfile } from "@handovr/discovery";
import {
  createDiscoveryModelDeadline,
  discoveryAbort,
  type AnalysisContext,
} from "@handovr/discovery/runtime";
import {
  discoveryRequestBody,
  openAiDiscoveryModel,
  supportedDiscoveryModel,
} from "../src/discovery/model-adapter.js";

const context: AnalysisContext = {
  omitted: 0,
  data: {
    objective: "Describe the synthetic process.",
    profile: businessProcessDiscoveryProfile,
    currentTurn: { id: "turn:one", text: "Finance verifies the invoice." },
    recentTurns: [],
    claims: [],
    gaps: [],
    contradictions: [],
    assessments: [],
    elapsedSeconds: 1,
    timeRemainingSeconds: 29,
    priorQuestionKeys: [],
  },
};
const proposal = {
  newClaims: [
    {
      proposalRef: "proposal:step",
      type: "process_step",
      statement: "Finance verifies the invoice.",
      confidence: 0.9,
      sourceTurnIds: ["turn:one"],
      uncertainty: null,
    },
  ],
  confirmedClaimIds: [],
  newGaps: [],
  resolvedGaps: [],
  potentialContradictions: [],
  coverageUpdates: [
    {
      dimensionId: "activities",
      state: "partial",
      evidenceTurnIds: ["turn:one"],
      reason: null,
    },
  ],
  proposedNextAction: "continue",
  callerIntent: null,
  spokenResponse: "Who approves the invoice?",
};

function response(
  value: unknown,
  status = "completed",
  model: string = legacyOpenAiModel,
) {
  return Response.json({
    status,
    model,
    output: [
      {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: JSON.stringify(value) }],
      },
    ],
    usage: {
      input_tokens: 100,
      output_tokens: 50,
      input_tokens_details: { cached_tokens: 20 },
    },
  });
}

function assertStrictObjects(schema: unknown) {
  if (!schema || typeof schema !== "object") return;
  if (Array.isArray(schema)) {
    schema.forEach(assertStrictObjects);
    return;
  }
  if (
    "type" in schema &&
    schema.type === "object" &&
    "properties" in schema &&
    schema.properties
  ) {
    expect(schema).toMatchObject({ additionalProperties: false });
    expect(
      "required" in schema && (schema.required as string[]).sort(),
    ).toEqual(Object.keys(schema.properties).sort());
  }
  for (const item of Object.values(schema)) assertStrictObjects(item);
}

const discoveryCandidates = [
  {
    name: "GPT-6 Luna",
    modelId: "gpt-6-luna",
    profile: lunaDiscoveryProfile,
    priced: 35,
    plan: 0.0021,
    reserve: 0.003,
    requestSha256:
      "7f24a6a8f2f70a727d5cfb61abfe1ad85c1ab5346c79931ee243b227960f4b89",
  },
  {
    name: "GPT-5.4 Nano",
    modelId: nanoOpenAiModel,
    profile: nanoDiscoveryProfile,
    priced: 82.5,
    plan: 0.00475,
    reserve: 0.006,
    requestSha256:
      "60eaab9fc5033cbc9048ff75c45ec423da98216ce30075984d2e4e1e1fc1e66a",
  },
] as const;

describe.each(discoveryCandidates)(
  "$name discovery compatibility",
  candidateCompatibility,
);

function candidateCompatibility({
  modelId,
  profile,
  priced,
  plan,
  reserve,
  requestSha256,
}: (typeof discoveryCandidates)[number]) {
  const reasoning = {
    type: "reasoning",
    summary: [{ type: "summary_text", text: "private fixture" }],
  };
  const message = {
    type: "message",
    role: "assistant",
    status: "completed",
    phase: "final_answer",
    content: [{ type: "output_text", text: JSON.stringify(proposal) }],
  };
  const usage = {
    input_tokens: 100,
    output_tokens: 50,
    output_tokens_details: { reasoning_tokens: 12 },
  };
  const execute = async (payload: Record<string, unknown>) => {
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ model: modelId, ...payload }));
    const model = openAiDiscoveryModel(
      { apiKey: "fixture", profile },
      transport,
    );
    const result = await model.analyzeTurn(
      context,
      new AbortController().signal,
    );
    expect(transport).toHaveBeenCalledOnce();
    expect(model.modelProfileId).toBe(profile);
    expect(JSON.stringify(result)).not.toContain("private fixture");
    return {
      result,
      request: JSON.parse(String(transport.mock.calls[0]?.[1]?.body)),
    };
  };

  it("preserves the strict schema and accepts a single final proposal with reasoning items", async () => {
    const { result, request } = await execute({
      status: "completed",
      output: [reasoning, reasoning, message],
      usage,
    });
    expect(result).toMatchObject({
      ok: true,
      value: { newClaims: [{ statement: "Finance verifies the invoice." }] },
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        reasoningTokens: 12,
        estimatedMicroUsd: priced,
      },
      accounting: { returnedModelId: modelId, modelIdentity: "exact_match" },
    });
    expect(request).toMatchObject({
      model: modelId,
      store: false,
      tools: [],
      reasoning: { effort: "none" },
      max_output_tokens: 2200,
      text: { format: { strict: true, name: "analyze_turn" } },
    });
    expect(request).not.toHaveProperty("temperature");
    expect(request.text).not.toHaveProperty("verbosity");
    assertStrictObjects(request.text.format.schema);
  });

  it.each([
    ["duplicate final messages", "completed", [message, reasoning, message]],
    [
      "unexpected tool output",
      "completed",
      [message, { type: "function_call" }],
    ],
    ["incomplete response", "incomplete", [message]],
    [
      "refusal",
      "completed",
      [
        {
          ...message,
          content: [{ type: "refusal", refusal: "private fixture" }],
        },
      ],
    ],
    ["commentary", "completed", [{ ...message, phase: "commentary" }]],
    [
      "schema violation",
      "completed",
      [{ ...message, content: [{ type: "output_text", text: "{}" }] }],
    ],
    [
      "invalid proposal JSON",
      "completed",
      [{ ...message, content: [{ type: "output_text", text: "{" }] }],
    ],
    [
      "extra authority field",
      "completed",
      [
        {
          ...message,
          content: [
            {
              type: "output_text",
              text: JSON.stringify({ ...proposal, lifecycle: "completed" }),
            },
          ],
        },
      ],
    ],
  ] as const)(
    "rejects %s and keeps a verified usage receipt",
    async (_kind, status, output) => {
      const { result } = await execute({ status, output, usage });
      expect(result).toMatchObject({
        ok: false,
        category: "invalid_output",
        usage: {
          inputTokens: 100,
          outputTokens: 50,
          reasoningTokens: 12,
          estimatedMicroUsd: priced,
        },
      });
    },
  );

  it("omits usage when no receipt was supplied", async () => {
    const { result } = await execute({
      status: "completed",
      output: [message],
    });
    expect(result.ok).toBe(true);
    expect(result.usage).toBeUndefined();
  });

  it.each([
    ["null receipt", modelId, null, true, "exact_match", "absent"],
    [
      "invalid receipt",
      modelId,
      { ...usage, input_tokens: -1 },
      false,
      "exact_match",
      "invalid",
    ],
    ["mismatched model", legacyOpenAiModel, usage, false, "mismatch", "valid"],
    ["missing model", undefined, usage, false, "missing", "valid"],
    [
      "unsafe model",
      "https://fixture.invalid/private-fixture",
      usage,
      false,
      "invalid",
      "valid",
    ],
  ] as const)(
    "applies the shared policy to %s",
    async (_label, model, supplied, ok, modelIdentity, usageReceipt) => {
      const { result } = await execute({
        status: "completed",
        output: [message],
        model,
        usage: supplied,
      });
      expect(result).toMatchObject({
        ok,
        accounting: {
          usageReceipt,
          modelIdentity,
          pricingAttribution: "unresolved",
        },
      });
      if (usageReceipt === "valid")
        expect(result.usage).toEqual({
          inputTokens: 100,
          outputTokens: 50,
          reasoningTokens: 12,
        });
      else expect(result.usage).toBeUndefined();
      if (!ok) expect(result).not.toHaveProperty("value");
    },
  );

  it("builds the representative candidate envelope offline even with a key", () => {
    const offline = runOfflineEnvelope(profile);
    expect(offline.status).toBe(0);
    expect(JSON.parse(offline.stdout)).toMatchObject({
      mode: "offline_dry_run",
      model: modelId,
      modelProfileId: profile,
      scenario: "complete-process",
      adapterEntries: 0,
      transportSubmissions: 0,
      outputTokenLimit: 2200,
      requestSha256,
      costPlan: { estimatedMaximumUsd: plan, reserveUsd: reserve },
    });
    expect(offline.stdout).not.toMatch(
      /synthetic-private-key|"instructions"|"sourceTurnIds"|"newClaims"/u,
    );
  });
}

const runOfflineEnvelope = (profile: string) => {
  const blocked =
    'globalThis.fetch = () => { throw new Error("Unexpected network"); };';
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  const args = [
    "--import",
    "tsx",
    "--import",
    "data:text/javascript," + encodeURIComponent(blocked),
    "scripts/discovery-envelope.mjs",
  ];
  const env = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    OPENAI_API_KEY: "synthetic-private-key",
    CI: "true",
  };
  return spawnSync(process.execPath, [...args, "--profile", profile], {
    cwd,
    env,
    encoding: "utf8",
    timeout: 12_000,
  });
};

it.each(["synthetic-private-key", legacyArtifactProfile])(
  "rejects an incompatible diagnostic profile %s",
  (rejectedProfile) => {
    const invalid = runOfflineEnvelope(rejectedProfile);
    expect(invalid.status).toBe(1);
    expect(invalid.stdout + invalid.stderr).not.toContain(
      "synthetic-private-key",
    );
  },
);

it("changes only the exact model and reasoning across the three discovery envelopes", () => {
  const legacy = JSON.parse(discoveryRequestBody(context));
  const luna = JSON.parse(discoveryRequestBody(context, lunaDiscoveryProfile));
  const nano = JSON.parse(discoveryRequestBody(context, nanoDiscoveryProfile));
  expect(nano).toEqual({
    ...legacy,
    model: nanoOpenAiModel,
    reasoning: { effort: "none" },
  });
  expect(nano).toEqual({ ...luna, model: nanoOpenAiModel });
  expect(nano).toMatchObject({
    input: [{ role: "user", content: JSON.stringify(context.data) }],
    text: {
      format: { type: "json_schema", name: "analyze_turn", strict: true },
    },
    max_output_tokens: 2200,
    store: false,
    tools: [],
  });
  expect(nano).not.toHaveProperty("stream");
});

it("validates the Mini pilot proposal through the Standard non-streaming adapter", async () => {
  const transport = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      status: "completed",
      model: miniOpenAiModel,
      service_tier: "default",
      output: [
        {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: JSON.stringify(proposal) }],
        },
      ],
      usage: {
        input_tokens: 100,
        output_tokens: 50,
        total_tokens: 150,
        input_tokens_details: { cached_tokens: 20 },
        output_tokens_details: { reasoning_tokens: 0 },
      },
    }),
  );
  const model = openAiDiscoveryModel(
    { apiKey: "fixture", profile: miniDiscoveryProfile },
    transport,
  );
  const result = await model.analyzeTurn(context, new AbortController().signal);
  expect(result).toMatchObject({
    ok: true,
    accounting: {
      returnedModelId: miniOpenAiModel,
      modelIdentity: "exact_match",
      pricingAttribution: "profile_rates",
    },
    usage: { inputTokens: 100, outputTokens: 50, estimatedMicroUsd: 286.5 },
  });
  expect(transport).toHaveBeenCalledOnce();
  const request = JSON.parse(String(transport.mock.calls[0]?.[1]?.body));
  expect(request).toEqual({
    ...JSON.parse(discoveryRequestBody(context, lunaDiscoveryProfile)),
    model: miniOpenAiModel,
    service_tier: "default",
  });
});

describe("structured OpenAI discovery adapter", () => {
  it("sends a strict schema derived from Zod, pins the model and separates data and instructions", async () => {
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response(proposal));
    const adapter = openAiDiscoveryModel({ apiKey: "fixture" }, transport);
    const result = await adapter.analyzeTurn(
      context,
      new AbortController().signal,
    );
    expect(transport).toHaveBeenCalledTimes(1);
    const [url, request] = transport.mock.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/responses");
    const body = JSON.parse(String(request?.body));
    expect(body).toMatchObject({
      model: supportedDiscoveryModel,
      store: false,
      tools: [],
      text: {
        format: { type: "json_schema", name: "analyze_turn", strict: true },
      },
      input: [{ role: "user", content: JSON.stringify(context.data) }],
    });
    expect(body.instructions).not.toContain(context.data.currentTurn.text);
    expect(body.instructions).toContain("Pending delivery records submission");
    expect(body.instructions).toContain(
      "quote an exact, complete caller clause",
    );
    expect(body.text.format.schema).toMatchObject({ type: "object" });
    assertStrictObjects(body.text.format.schema);
    expect(result).toMatchObject({
      ok: true,
      value: { newClaims: [{ statement: "Finance verifies the invoice." }] },
      usage: { inputTokens: 100, outputTokens: 50, estimatedMicroUsd: 114 },
    });
    if (result.ok) {
      expect(result.value.newClaims[0]).not.toHaveProperty("uncertainty");
      expect(result.value.coverageUpdates[0]).not.toHaveProperty("reason");
      expect(result.value).not.toHaveProperty("callerIntent");
    }
  });

  it("accepts an unfamiliar caller expression over the unchanged strict transport", async () => {
    const callerIntent = {
      turnId: "turn:one",
      intent: "stop",
      excerpt: "I think we should bring this interview to a conclusion.",
    };
    const adapter = openAiDiscoveryModel(
      { apiKey: "fixture" },
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(response({ ...proposal, callerIntent })),
    );
    expect(
      await adapter.analyzeTurn(context, new AbortController().signal),
    ).toMatchObject({
      ok: true,
      value: { callerIntent },
    });
  });

  it.each([
    [
      "caller-controlled lifecycle metadata",
      () =>
        response({
          ...proposal,
          callerIntent: {
            turnId: "turn:one",
            intent: "stop",
            excerpt: "Stop",
            lifecycle: "completed",
          },
        }),
    ],
    [
      "authoritative claim ID",
      () =>
        response({
          ...proposal,
          newClaims: [{ ...proposal.newClaims[0], id: "claim:fake" }],
        }),
    ],
    [
      "model-assigned score",
      () => response({ ...proposal, coverageScore: 99 }),
    ],
    [
      "refusal",
      () =>
        Response.json({
          status: "completed",
          output: [
            {
              type: "message",
              role: "assistant",
              content: [{ type: "refusal", refusal: "Cannot analyze." }],
            },
          ],
        }),
    ],
    ["incomplete response", () => response(proposal, "incomplete")],
    ["malformed JSON envelope", () => new Response("invalid", { status: 200 })],
  ] as const)("rejects %s without a retry", async (_label, makeResponse) => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(makeResponse());
    expect(
      await openAiDiscoveryModel({ apiKey: "fixture" }, transport).analyzeTurn(
        context,
        new AbortController().signal,
      ),
    ).toMatchObject({ ok: false, category: "invalid_output" });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each([
    [429, "rate_limit"],
    [503, "provider_unavailable"],
  ] as const)("classifies HTTP %s", async (status, expected) => {
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("fixture", { status }));
    expect(
      await openAiDiscoveryModel({ apiKey: "fixture" }, transport).analyzeTurn(
        context,
        new AbortController().signal,
      ),
    ).toEqual({ ok: false, category: expected });
  });

  it("bounds a decompressed envelope and cancels its unread stream", async () => {
    const cancel = vi.fn();
    const observe = vi.fn();
    const transport = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(128 * 1024 + 1));
          },
          cancel,
        }),
      ),
    );
    const adapter = openAiDiscoveryModel({ apiKey: "fixture" }, transport);
    await expect(
      adapter.analyzeTurn(context, new AbortController().signal, observe),
    ).resolves.toEqual({ ok: false, category: "invalid_output" });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(observe.mock.calls.map(([event]) => event.event)).toEqual([
      "adapter_entered",
      "http_submitted",
      "http_headers",
      "http_body_started",
      "model_diagnostic",
    ]);
  });

  it("uses the supplied production cutoff after serialization, with entry but zero transport submissions", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    const observed = vi.fn();
    const transport = vi.fn<typeof fetch>();
    const adapter = openAiDiscoveryModel({ apiKey: "fixture" }, transport);
    const deadline = createDiscoveryModelDeadline(
      new AbortController().signal,
      100,
      discoveryAbort.model_deadline,
      0,
    );
    try {
      const slow = {
        ...context,
        data: {
          ...context.data,
          toJSON() {
            clock.mockReturnValue(100);
            return context.data;
          },
        },
      };
      const result = await adapter.analyzeTurn(
        slow,
        deadline.signal,
        observed,
        deadline.isActive,
      );
      expect(result).toEqual({ ok: false, category: "timeout" });
      expect(deadline.signal.aborted).toBe(true);
      expect(observed.mock.calls.map(([event]) => event.event)).toEqual([
        "adapter_entered",
      ]);
      expect(transport).not.toHaveBeenCalled();
    } finally {
      deadline.close();
      clock.mockRestore();
    }
  });

  it("does not invoke transport when cancelled", async () => {
    const transport = vi.fn<typeof fetch>();
    const aborted = new AbortController();
    aborted.abort();
    expect(
      await openAiDiscoveryModel({ apiKey: "fixture" }, transport).analyzeTurn(
        context,
        aborted.signal,
      ),
    ).toEqual({ ok: false, category: "cancelled" });
    expect(transport).not.toHaveBeenCalled();
  });
});

describe("standalone discovery diagnostic", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const preflight = [
    "--confirm-owner-approval",
    "--confirm-usage-reconciled",
    "--remaining-usd",
    "0.02",
    "--verified-estimate-usd",
    "0.00752",
    "--profile",
    "openai-4.1-mini-discovery-v1",
  ];
  it.each([undefined, "fake-key-that-must-stay-private"])(
    "defaults to an offline diagnostic with synthetic key %s",
    (fixtureKey) => {
      const sandboxFetch =
        'globalThis.fetch = () => { throw new Error("Unexpected network request"); };';
      const result = spawnSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "--import",
          "data:text/javascript," + encodeURIComponent(sandboxFetch),
          "scripts/discovery-envelope.mjs",
        ],
        {
          cwd: fileURLToPath(new URL("../", import.meta.url)),
          env: {
            PATH: process.env.PATH,
            SystemRoot: process.env.SystemRoot,
            TEMP: process.env.TEMP,
            TMP: process.env.TMP,
            OPENAI_API_KEY: fixtureKey,
          },
          encoding: "utf8",
          timeout: 12_000,
        },
      );
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({
        mode: "offline_dry_run",
        adapterEntries: 0,
        retryCount: 0,
        transportEntered: false,
        requestBytes: 7849,
        requestSha256:
          "f37ea9f8e5dc47046d9a97285be6a3d431cdadd93b5443e122d9fd7ca7f6dc63",
        schemaBytes: 4025,
        promptBytes: 2492,
        outputTokenLimit: 2200,
        deadlineMs: 20_000,
      });
      expect(result.stdout).not.toContain("fake-key-that-must-stay-private");
    },
  );

  it("requires explicit execution selection and every preflight confirmation", () => {
    expect(selectDiscoveryDiagnosticMode(["--dry-run"])).toBe(
      "offline_dry_run",
    );
    expect(() => selectDiscoveryDiagnosticMode(["--execute-live"])).toThrow();
    expect(() =>
      selectDiscoveryDiagnosticMode([
        "--execute-live",
        ...preflight.slice(0, -2),
      ]),
    ).toThrow();
    expect(() => selectDiscoveryDiagnosticMode(preflight)).toThrow();
    expect(() =>
      selectDiscoveryDiagnosticMode([
        "--dry-run",
        "--execute-live",
        ...preflight,
      ]),
    ).toThrow();
    expect(
      selectDiscoveryDiagnosticMode(["--execute-live", ...preflight]),
    ).toBe("authorized_live_provider");
  });

  it.each(["0.0001", "NaN", "9", "0x1", "-0.03"])(
    "rejects an invalid remaining-allowance configuration %s",
    (allowance) => {
      expect(() =>
        selectDiscoveryDiagnosticMode([
          "--execute-live",
          ...preflight.slice(0, 3),
          allowance,
          ...preflight.slice(4),
        ]),
      ).toThrow();
    },
  );

  const run = (
    transport: typeof fetch,
    changes: Partial<Parameters<typeof runDiscoveryDiagnostic>[0]> = {},
  ) =>
    runDiscoveryDiagnostic({
      apiKey: "fixture-secret",
      prepare: () => context,
      signal: new AbortController().signal,
      transport,
      ...changes,
    });

  it.each([
    [
      "gpt-6-luna",
      { input_tokens: 100, output_tokens: 50 },
      "ok",
      "exact_match",
      "known",
    ],
    [
      undefined,
      { input_tokens: 100, output_tokens: 50 },
      "invalid_output",
      "missing",
      "known",
    ],
    [
      legacyOpenAiModel,
      { input_tokens: 100, output_tokens: 50 },
      "invalid_output",
      "mismatch",
      "known",
    ],
    [
      "gpt-6-luna",
      { input_tokens: 100, output_tokens: "fixture-private" },
      "invalid_output",
      "exact_match",
      "invalid",
    ],
    [
      "https://fixture.invalid/fixture-private",
      null,
      "invalid_output",
      "invalid",
      "unknown",
    ],
  ] as const)(
    "records redacted candidate attribution for %s",
    async (model, usage, outcome, modelIdentity, state) => {
      const transport = vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          status: "completed",
          model,
          usage,
          output: [
            {
              type: "reasoning",
              summary: [{ type: "summary_text", text: "fixture-private" }],
            },
            {
              type: "message",
              role: "assistant",
              content: [
                { type: "output_text", text: JSON.stringify(proposal) },
              ],
            },
          ],
        }),
      );
      const result = await run(transport, { profile: lunaDiscoveryProfile });
      expect(result).toMatchObject({
        requestedModelId: "gpt-6-luna",
        requestedProfileId: lunaDiscoveryProfile,
        outcome,
        providerCompleted: true,
        proposalSchemaValid: outcome === "ok" ? true : null,
        responseAccounting: {
          modelIdentity,
          pricingAttribution: outcome === "ok" ? "profile_rates" : "unresolved",
        },
        usage: { state },
        transportSubmissions: 1,
        retryCount: 0,
      });
      if (state === "known" && outcome !== "ok") {
        expect(result.usage).toEqual({
          state,
          inputTokens: 100,
          outputTokens: 50,
        });
      }
      if (model === legacyOpenAiModel)
        expect(result.responseAccounting?.returnedModelId).toBe(
          legacyOpenAiModel,
        );
      expect(JSON.stringify(result)).not.toContain("fixture-private");
      expect(JSON.stringify(result)).not.toContain("fixture-secret");
      expect(transport).toHaveBeenCalledOnce();
    },
  );

  it("rejects a missing key in the explicitly selected runner", async () => {
    const transport = vi.fn<typeof fetch>();
    await expect(run(transport, { apiKey: "" })).rejects.toThrow(
      /operator-provided/,
    );
    expect(transport).not.toHaveBeenCalled();
  });

  it("stops already-expired preparation before adapter entry even before the timer fires", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    const transport = vi.fn<typeof fetch>();
    const result = await run(transport, {
      prepare: () => {
        clock.mockReturnValue(diagnosticDeadlineMs);
        return context;
      },
    });
    expect(result).toMatchObject({
      outcome: "timeout",
      adapterEntries: 0,
      elapsedMs: diagnosticDeadlineMs,
    });
    expect(transport).not.toHaveBeenCalled();
  });

  it("bounds non-cooperative async preparation before adapter entry", async () => {
    vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
    const transport = vi.fn<typeof fetch>();
    const promise = run(transport, {
      prepare: () => new Promise<AnalysisContext>(() => {}),
    });
    await vi.advanceTimersByTimeAsync(diagnosticDeadlineMs);
    await expect(promise).resolves.toMatchObject({
      outcome: "timeout",
      adapterEntries: 0,
    });
    expect(transport).not.toHaveBeenCalled();
  });

  it("completes exactly one fast scripted response and emits only redacted observations", async () => {
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response(proposal));
    const result = await run(transport);
    expect(result).toMatchObject({
      mode: "scripted_transport",
      outcome: "ok",
      responseValidity: "valid",
      adapterEntries: 1,
      retryCount: 0,
      transportEntered: true,
      httpStatus: 200,
      responseConfirmed: true,
      responseCompleted: true,
      lastStage: "proposal_schema_checked",
      usage: {
        state: "known",
        inputTokens: 100,
        outputTokens: 50,
        estimatedMicroUsd: 114,
      },
    });
    expect(result.observations.map(({ event }) => event)).toEqual([
      "adapter_entered",
      "http_submitted",
      "http_headers",
      "http_body_started",
      "http_body_completed",
      "response_parsed",
      "proposal_schema_checked",
    ]);
    expect(JSON.stringify(result)).not.toMatch(
      /fixture-secret|Finance verifies|Who approves|authorization/u,
    );
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each([
    "cooperative headers",
    "non-cooperative headers",
    "cooperative body",
    "non-cooperative body",
  ])("returns exactly one bounded timeout for %s", async (kind) => {
    vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
    const body = kind.endsWith("body");
    const nonCooperative = kind.startsWith("non-cooperative");
    let providerSignal: AbortSignal | null | undefined;
    const partial = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("{"));
        },
      }),
    );
    if (body && nonCooperative) {
      const stream = partial.body!;
      const reader = stream.getReader();
      vi.spyOn(stream, "getReader").mockReturnValue(reader);
      vi.spyOn(reader, "read")
        .mockResolvedValueOnce({ done: false, value: Uint8Array.of(123) })
        .mockImplementation(
          () => new Promise<Awaited<ReturnType<typeof reader.read>>>(() => {}),
        );
    }
    const transport = vi.fn<typeof fetch>((_url, options) => {
      providerSignal = options?.signal;
      if (body) return Promise.resolve(partial);
      return new Promise((_resolve, reject) => {
        if (!nonCooperative)
          providerSignal?.addEventListener(
            "abort",
            () => reject(providerSignal?.reason),
            { once: true },
          );
      });
    });
    const promise = run(transport);
    await vi.advanceTimersByTimeAsync(diagnosticDeadlineMs);
    const result = await promise;
    expect(result).toMatchObject({
      outcome: "timeout",
      elapsedMs: diagnosticDeadlineMs,
      adapterEntries: 1,
      retryCount: 0,
      responseConfirmed: body,
      responseCompleted: false,
      lastStage: body ? "http_body_started" : "http_submitted",
      diagnostic: body ? "body_deadline" : "model_deadline",
      usage: { state: "unknown" },
    });
    expect(providerSignal?.aborted).toBe(true);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("returns cancellation without touching preparation or adapter when already cancelled", async () => {
    const prepare = vi.fn(() => context);
    const transport = vi.fn<typeof fetch>();
    const result = await run(transport, {
      prepare,
      signal: AbortSignal.abort("private-cancel-reason"),
    });
    expect(result).toMatchObject({
      outcome: "cancelled",
      diagnostic: "external_cancellation",
      adapterEntries: 0,
    });
    expect(prepare).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain("private-cancel-reason");
  });

  it.each([
    ["timeout", undefined, legacyOpenAiModel],
    ["cancelled", undefined, legacyOpenAiModel],
    ["timeout", nanoDiscoveryProfile, nanoOpenAiModel],
    ["cancelled", nanoDiscoveryProfile, nanoOpenAiModel],
  ] as const)(
    "keeps a %s result for %s and trace immutable after late completion",
    async (kind, profile, model) => {
      vi.useFakeTimers({
        toFake: ["performance", "clearTimeout", "setTimeout"],
      });
      const cancellation = new AbortController();
      let complete!: (value: Response) => void;
      const transport = vi.fn<typeof fetch>(
        () =>
          new Promise((resolve) => {
            complete = resolve;
          }),
      );
      const operation = run(transport, {
        signal: cancellation.signal,
        ...(profile && { profile }),
      });
      await vi.advanceTimersByTimeAsync(
        kind === "timeout" ? diagnosticDeadlineMs : 5,
      );
      if (kind === "cancelled") cancellation.abort();
      const received = await operation;
      expect(received).toMatchObject({
        outcome: kind,
        lastStage: "http_submitted",
        responseConfirmed: false,
        responseValidity: "unknown",
        adapterEntries: 1,
        usage: { state: "unknown" },
      });
      const beforeLate = JSON.stringify(received);
      complete(response(proposal, "completed", model));
      await vi.advanceTimersByTimeAsync(1);
      expect(JSON.stringify(received)).toBe(beforeLate);
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    [
      () => new Response("private-provider-body", { status: 429 }),
      "rate_limit",
      "unknown",
    ],
    [
      () => new Response("private-provider-body", { status: 403 }),
      "provider_rejection",
      "unknown",
    ],
    [
      () => new Response(new Uint8Array(128 * 1024 + 1)),
      "invalid_envelope",
      "unknown",
    ],
    [
      () => new Response("private-provider-body"),
      "invalid_envelope",
      "unknown",
    ],
    [() => response({ fake: true }), "invalid_proposal", "known"],
  ] as const)(
    "preserves %s outcome and never retries",
    async (make, diagnostic, usage) => {
      const transport = vi.fn<typeof fetch>().mockResolvedValue(make());
      const result = await run(transport);
      expect(result).toMatchObject({
        diagnostic,
        adapterEntries: 1,
        retryCount: 0,
        usage: { state: usage },
      });
      expect(transport).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(result)).not.toContain("private-provider-body");
    },
  );
});
