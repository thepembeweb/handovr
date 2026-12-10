import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  analyzeTurnResultSchema,
  lunaDiscoveryProfile,
  resolveOpenAiProfile,
} from "@handovr/contracts";
import { businessProcessDiscoveryProfile } from "@handovr/discovery";
import {
  createDiscoveryModelDeadline,
  discoveryAbort,
  type AnalysisContext,
} from "@handovr/discovery/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  diagnosticDeadlineMs,
  discoveryDiagnosticMeasurementsSchema,
  runDiscoveryDiagnostic,
  selectDiscoveryDiagnostic,
} from "../src/discovery/diagnostic.js";
import { streamingLimits } from "../src/discovery/diagnostic-sse.js";
import { observeDiscoveryStream } from "../src/discovery/diagnostic-stream.js";
import {
  discoveryRequestBody,
  maxDiscoveryProposalBytes,
} from "../src/discovery/model-adapter.js";

const proposal = JSON.stringify({
  newClaims: [],
  confirmedClaimIds: [],
  newGaps: [],
  resolvedGaps: [],
  potentialContradictions: [],
  coverageUpdates: [],
  proposedNextAction: "continue",
  callerIntent: null,
  spokenResponse: "Private résumé text",
});
const location = { output_index: 1, content_index: 0, item_id: "msg_test" };
const receipt = {
  input_tokens: 10,
  output_tokens: 3,
  total_tokens: 13,
  input_tokens_details: { cached_tokens: 2 },
  output_tokens_details: { reasoning_tokens: 1 },
};
const message = {
  type: "message",
  id: location.item_id,
  role: "assistant",
  content: [{ type: "output_text", text: proposal }],
};
const reasoning = {
  type: "reasoning",
  id: "rs_test",
  summary: [{ text: "Private reasoning" }],
};

function event(
  type: string,
  sequence_number: number,
  fields: Record<string, unknown> = {},
  newline = "\n",
) {
  return [
    "event: " + type,
    "data: " + JSON.stringify({ type, sequence_number, ...fields }),
    "",
    "",
  ].join(newline);
}

function terminal(
  fields: Record<string, unknown> = {},
  status = "completed",
  sequence = 12,
) {
  return event("response." + status, sequence, {
    response: {
      id: "resp_test",
      object: "response",
      status,
      model: "gpt-6-luna",
      output: [reasoning, message],
      usage: receipt,
      ...fields,
    },
  });
}

const progress = event("response.created", 0, {
  response: {
    id: "resp_test",
    object: "response",
    status: "in_progress",
    model: "gpt-6-luna",
    usage: receipt,
  },
});
const inProgress = event("response.in_progress", 1, {
  response: {
    id: "resp_test",
    object: "response",
    status: "in_progress",
    model: "gpt-6-luna",
    usage: receipt,
  },
});
const reasoningItem = event("response.output_item.added", 3, {
  output_index: 0,
  item: reasoning,
});
const item = event("response.output_item.added", 4, {
  output_index: 1,
  item: message,
});
const empty = event("response.output_text.delta", 5, {
  ...location,
  delta: "",
});
const delta = event("response.output_text.delta", 7, {
  ...location,
  delta: proposal,
});
const done = event("response.output_text.done", 9, {
  ...location,
  text: proposal,
});
const frames = [
  progress,
  inProgress,
  reasoningItem,
  item,
  empty,
  delta,
  done,
  terminal(),
];
const bytes = (value: string) => new TextEncoder().encode(value);
const sseHeaders = { "content-type": "text/event-stream; charset=utf-8" };

function response(
  parts: (string | Uint8Array)[],
  keepOpen = false,
  cancel = vi.fn(),
) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const part of parts)
          controller.enqueue(typeof part === "string" ? bytes(part) : part);
        if (!keepOpen) controller.close();
      },
      cancel,
    }),
    { headers: sseHeaders },
  );
}

const context: AnalysisContext = {
  omitted: 0,
  data: {
    objective: "Describe the synthetic process.",
    profile: businessProcessDiscoveryProfile,
    currentTurn: {
      id: "turn:one",
      text: "Finance verifies the supplier's tax documents.",
    },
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
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function run(
  transport: typeof fetch,
  overrides: Partial<Parameters<typeof runDiscoveryDiagnostic>[0]> = {},
) {
  return runDiscoveryDiagnostic({
    apiKey: "synthetic-private-key",
    profile: lunaDiscoveryProfile,
    observationMode: "streaming",
    prepare: () => context,
    signal: new AbortController().signal,
    transport,
    ...overrides,
  });
}

function scripted(parts: (string | Uint8Array)[]) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(parts));
  return run(fetcher);
}

describe("diagnostic streaming admission and timing", () => {
  const live = [
    "--profile",
    lunaDiscoveryProfile,
    "--stream",
    "--execute-live",
    "--confirm-owner-approval",
    "--confirm-usage-reconciled",
    "--remaining-usd",
    "0.198",
    "--verified-estimate-usd",
    "0.00235",
  ];
  it("preserves offline default and requires an explicit Luna profile and attestations", () => {
    expect(selectDiscoveryDiagnostic([])).toMatchObject({
      mode: "offline_dry_run",
      observationMode: "non_streaming",
    });
    expect(
      selectDiscoveryDiagnostic([
        "--profile",
        lunaDiscoveryProfile,
        "--stream",
      ]),
    ).toMatchObject({
      mode: "offline_dry_run",
      observationMode: "streaming",
    });
    expect(selectDiscoveryDiagnostic(live)).toMatchObject({
      mode: "authorized_live_provider",
      observationMode: "streaming",
    });
    for (const args of [
      ["--stream"],
      ["--profile", "unknown", "--stream"],
      ["--stream=false"],
      [...live, "--dry-run"],
      [...live, "--stream"],
      live.slice(0, 4),
      [...live.slice(0, -1), "0.0021"],
    ])
      expect(() => selectDiscoveryDiagnostic(args)).toThrow();
  });

  it("keeps the explicit streaming CLI offline even with an API key present", () => {
    const cli = fileURLToPath(
      new URL("../scripts/discovery-envelope.mjs", import.meta.url),
    );
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", cli, "--profile", lunaDiscoveryProfile, "--stream"],
      {
        cwd: fileURLToPath(new URL("../", import.meta.url)),
        encoding: "utf8",
        env: { ...process.env, OPENAI_API_KEY: "synthetic-private-key" },
        timeout: 20_000,
      },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      observationMode: "streaming",
      mode: "offline_dry_run",
      adapterEntries: 0,
      transportSubmissions: 0,
      requestParity: {
        onlyStreamOptionAdded: true,
        nonStreamingBytes: 7866,
        streamingBytes: 7880,
      },
    });
    expect(result.stdout).not.toContain("synthetic-private-key");
  }, 25_000);

  it("blocks paid runs in CI, without approval or clean SHA, or with a different observation mode", async () => {
    const provider = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", provider);
    vi.stubEnv("CI", "true");
    const sourceSha = "a".repeat(40);
    await expect(
      run(provider, { transport: undefined, sourceSha, liveArguments: live }),
    ).rejects.toThrow(/outside CI/u);
    vi.stubEnv("CI", "");
    vi.stubEnv("GITHUB_ACTIONS", "");
    for (const overrides of [
      { sourceSha, liveArguments: live.slice(0, 4) },
      { liveArguments: live },
      { sourceSha, liveArguments: live.filter((arg) => arg !== "--stream") },
    ]) {
      await expect(
        run(provider, { transport: undefined, ...overrides }),
      ).rejects.toThrow();
    }
    expect(provider).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("uses one submission, matches the production request exactly, and redacts all content", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(response(frames));
    const result = await run(transport);
    expect(result).toMatchObject({
      outcome: "ok",
      observationMode: "streaming",
      transportSubmissions: 1,
      retryCount: 0,
      providerCompleted: true,
      proposalSchemaValid: true,
      streaming: {
        providerStatus: "completed",
        outputTextCompleted: true,
        streamClosed: true,
      },
      responseAccounting: {
        modelIdentity: "exact_match",
        usageReceipt: "valid",
        pricingAttribution: "profile_rates",
      },
      usage: {
        state: "known",
        inputTokens: 10,
        outputTokens: 3,
        cachedInputTokens: 2,
        reasoningTokens: 1,
      },
    });
    expect(transport).toHaveBeenCalledOnce();
    const [url, request] = transport.mock.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(request).toMatchObject({ redirect: "error", method: "POST" });
    expect(JSON.parse(String(request?.body))).toEqual({
      ...JSON.parse(discoveryRequestBody(context, lunaDiscoveryProfile)),
      stream: true,
    });
    expect(JSON.stringify(result)).not.toMatch(
      /Private|synthetic-private-key|msg_test|resp_test/u,
    );
    expect(result.observations.map(({ event }) => event)).toEqual([
      "adapter_entered",
      "http_submitted",
      "http_headers",
      "http_body_started",
      "first_sse_event",
      "first_output_text",
      "output_text_done",
      "terminal_response",
      "response_parsed",
      "provider_metadata_checked",
      "http_body_completed",
      "proposal_validation_started",
      "proposal_schema_checked",
      "diagnostic_completed",
    ]);
  });

  it("times transport, nonempty output, terminal response and EOF independently", async () => {
    vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
    const at = (delay: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, delay));
    const transport: typeof fetch = async () => {
      await at(25);
      let next = 0;
      const chunks = [progress + empty, delta, done, terminal(), null] as const;
      return new Response(
        new ReadableStream({
          async pull(controller) {
            await at(10);
            const chunk = chunks[next++];
            if (chunk == null) controller.close();
            else controller.enqueue(bytes(chunk));
          },
        }),
        { headers: sseHeaders },
      );
    };
    const pending = run(transport);
    await vi.advanceTimersByTimeAsync(75);
    const result = await pending;
    expect(result).toMatchObject({
      outcome: "ok",
      elapsedMs: 75,
      durationsMs: { submissionToHeaders: 25 },
      streaming: {
        durationsMs: {
          submissionToFirstText: 45,
          headersToFirstText: 20,
          firstToFinalText: 10,
          finalTextToTerminalResponse: 10,
          firstTextToTerminalResponse: 20,
          terminalResponseToStreamClosure: 10,
        },
      },
    });
  });
});

describe("diagnostic SSE framing and bounds", () => {
  it.each(["\n", "\r\n", "\r"])(
    "handles newline %j at arbitrary byte boundaries",
    async (ending) => {
      const wire = bytes(
        "\uFEFF:comment\n\n" + frames.join("").replaceAll("\n", ending),
      );
      const fragments = Array.from(wire, (byte) => Uint8Array.of(byte));
      const result = await scripted(fragments);
      expect(result.outcome).toBe("ok");
    },
  );

  it("handles multiple frames per chunk, multiline data and the optional end marker", async () => {
    const multiline = progress.replace('"response":', '\ndata: "response":');
    expect(
      (
        await scripted([
          multiline + frames.slice(1).join("") + "data: [DONE]\n\n",
        ])
      ).outcome,
    ).toBe("ok");
  });
  it.each([
    ["malformed JSON", ["data: {\n\n"], "stream_event"],
    [
      "mismatched event name",
      [
        progress.replace(
          "event: response.created",
          "event: response.in_progress",
        ),
      ],
      "stream_framing",
    ],
    ["invalid UTF-8", [Uint8Array.of(255)], "stream_framing"],
    ["unterminated frame", [terminal().trimEnd()], "stream_framing"],
    ["end marker without terminal", ["data: [DONE]\n\n"], "stream_framing"],
  ] as const)("rejects %s", async (_name, parts, diagnostic) => {
    expect(await scripted([...parts])).toMatchObject({
      outcome: "invalid_output",
      diagnostic,
    });
  });

  it.each([
    [
      "pending bytes",
      () => ["data: " + " ".repeat(streamingLimits.pendingBytes)],
    ],
    [
      "individual event bytes",
      () => ["data: " + " ".repeat(streamingLimits.eventBytes + 1) + "\n\n"],
    ],
    [
      "total bytes",
      () =>
        Array.from({ length: 17 }, () => ":" + "a".repeat(256 * 1024) + "\n\n"),
    ],
    [
      "event count",
      () => [
        Array.from({ length: streamingLimits.events + 1 }, (_, i) =>
          event("response.future", i + 1),
        ).join(""),
      ],
    ],
    [
      "assembled text",
      () => [
        event("response.output_text.delta", 0, {
          ...location,
          delta: "a".repeat(maxDiscoveryProposalBytes),
        }),
        event("response.output_text.delta", 1, { ...location, delta: "é" }),
      ],
    ],
    [
      "text done bytes",
      () => [
        event("response.output_text.done", 0, {
          ...location,
          text: "é".repeat(maxDiscoveryProposalBytes),
        }),
      ],
    ],
    [
      "final response bytes",
      () => [
        terminal({
          instructions: "a".repeat(streamingLimits.finalResponseBytes),
        }),
      ],
    ],
  ] as const)(
    "enforces the %s bound and cancels the reader",
    async (_name, parts) => {
      const cancel = vi.fn();
      const result = await run(async () => response(parts(), true, cancel));
      expect(result).toMatchObject({
        outcome: "invalid_output",
        diagnostic: "stream_limit",
        streaming: { streamClosed: null },
      });
      expect(cancel).toHaveBeenCalledOnce();
    },
  );

  it("keeps confirmed usage when a limit is exceeded after terminal receipt", async () => {
    const excess = "data: " + " ".repeat(streamingLimits.pendingBytes);
    const result = await scripted([frames.join("") + excess]);
    expect(result).toMatchObject({
      outcome: "invalid_output",
      diagnostic: "stream_limit",
      usage: { state: "known", inputTokens: 10 },
      streaming: { providerStatus: "completed", streamClosed: null },
    });
  });

  it("bounds diagnostic observations independently of the event count", async () => {
    const malformed = JSON.stringify({ unexpected: true });
    const result = await scripted([
      ...frames.slice(0, 5),
      event("response.output_text.delta", 7, { ...location, delta: malformed }),
      event("response.output_text.done", 9, { ...location, text: malformed }),
      terminal({
        output: [
          { ...reasoning },
          { ...message, content: [{ type: "output_text", text: malformed }] },
        ],
      }),
    ]);
    expect(result.diagnostic).toBe("invalid_proposal");
    expect(result.observations).toHaveLength(streamingLimits.observations);
    expect(
      discoveryDiagnosticMeasurementsSchema.shape.observations.safeParse([
        ...result.observations,
        result.observations[0],
      ]).success,
    ).toBe(false);
  });
});

describe("terminal authority and accounting", () => {
  it.each([
    ["incomplete", "stream_incomplete", "invalid_output"],
    ["failed", "stream_failed", "provider_unavailable"],
  ] as const)(
    "records %s and the terminal receipt",
    async (status, diagnostic, outcome) => {
      expect(await scripted([progress, terminal({}, status)])).toMatchObject({
        outcome,
        diagnostic,
        providerCompleted: false,
        streaming: {
          providerStatus: status,
          outputTextCompleted: null,
          streamClosed: true,
        },
        usage: { state: "known", inputTokens: 10 },
      });
    },
  );

  it("never treats refusal, metadata, or provider error as generated text", async () => {
    const refusal = event("response.refusal.done", 7, {
      ...location,
      refusal: "Private refusal",
    });
    const error = event("error", 8, {
      code: "internal",
      message: "Private error",
      param: null,
    });
    const failed = await scripted([progress, refusal, error]);
    expect(failed).toMatchObject({
      outcome: "provider_unavailable",
      diagnostic: "stream_provider_error",
      streaming: {
        providerStatus: "error",
        durationsMs: { headersToFirstText: null },
      },
      usage: { state: "unknown" },
    });
    expect(JSON.stringify(failed)).not.toContain("Private");
    expect(await scripted([progress, refusal, terminal()])).toMatchObject({
      diagnostic: "stream_refusal",
      usage: { state: "known" },
    });
  });

  it.each([
    ["missing terminal", [...frames.slice(0, -1)], "stream_missing_terminal"],
    [
      "duplicate completion",
      [
        ...frames,
        terminal(
          { usage: { input_tokens: 999, output_tokens: 100 } },
          "completed",
          13,
        ),
      ],
      "stream_after_terminal",
    ],
    [
      "failure followed by completion",
      [terminal({}, "failed"), terminal({}, "completed", 13)],
      "stream_after_terminal",
    ],
    ["older sequence after a new event", [item, progress], "stream_event"],
    [
      "output after terminal",
      [
        terminal(),
        event("response.output_text.delta", 13, {
          ...location,
          delta: proposal,
        }),
      ],
      "stream_after_terminal",
    ],
    [
      "unexpected tool item",
      [
        event("response.output_item.added", 3, {
          output_index: 0,
          item: { id: "tool", type: "function_call" },
        }),
      ],
      "stream_event",
    ],
    [
      "incompatible final output",
      [
        done,
        terminal({
          output: [
            { ...message, content: [{ type: "output_text", text: "{}" }] },
          ],
        }),
      ],
      "stream_inconsistent_output",
    ],
    [
      "ambiguous final output",
      [terminal({ output: [message, message] })],
      "invalid_envelope",
    ],
    [
      "inconsistent response identity",
      [progress, terminal({ id: "other_response" })],
      "stream_inconsistent_output",
    ],
    [
      "oversized final proposal",
      [
        terminal({
          output: [
            {
              ...message,
              content: [
                {
                  type: "output_text",
                  text: "é".repeat(maxDiscoveryProposalBytes),
                },
              ],
            },
          ],
        }),
      ],
      "stream_limit",
    ],
    [
      "conflicting status in terminal",
      [terminal({ status: "failed" })],
      "stream_event",
    ],
    [
      "wrong content index",
      [
        event("response.output_text.done", 1, {
          ...location,
          content_index: 1,
          text: proposal,
        }),
        terminal(),
      ],
      "stream_inconsistent_output",
    ],
  ] as const)("rejects %s", async (_name, parts, diagnostic) => {
    expect(await scripted([...parts])).toMatchObject({
      diagnostic,
      proposalSchemaValid: null,
    });
  });

  it("allows additive events without accepting their output or accounting", async () => {
    const future = event("response.future", 6, {
      delta: "Private text",
      usage: { input_tokens: 999 },
    });
    const result = await scripted([
      ...frames.slice(0, 5),
      future,
      ...frames.slice(5),
    ]);
    expect(result).toMatchObject({ outcome: "ok", usage: { inputTokens: 10 } });
    expect(JSON.stringify(result)).not.toContain("Private");
  });

  it("preserves the first receipt when a second terminal is rejected", async () => {
    const result = await scripted([
      terminal({}, "failed"),
      terminal(
        { usage: { input_tokens: 999, output_tokens: 100 } },
        "completed",
        13,
      ),
    ]);
    expect(result).toMatchObject({
      diagnostic: "stream_after_terminal",
      streaming: { providerStatus: "failed" },
      providerCompleted: false,
      usage: { inputTokens: 10 },
    });
  });

  it.each([
    [undefined, "missing"],
    ["gpt-6-luna-2099-01-01", "mismatch"],
    ["https://example.invalid/private", "invalid"],
  ] as const)(
    "requires exact final model identity for %s",
    async (model, modelIdentity) => {
      const result = await scripted([terminal({ model })]);
      expect(result).toMatchObject({
        outcome: "invalid_output",
        responseAccounting: { modelIdentity, pricingAttribution: "unresolved" },
        usage: { state: "known", inputTokens: 10 },
      });
      expect(result.usage).not.toHaveProperty("estimatedMicroUsd");
      expect(JSON.stringify(result)).not.toContain("example.invalid");
    },
  );

  it("rejects a reported intermediate model mismatch and retains final usage", async () => {
    const otherModel = progress.replace(
      "gpt-6-luna",
      "gpt-6-luna-unrecognized",
    );
    expect(await scripted([otherModel, terminal()])).toMatchObject({
      diagnostic: "stream_inconsistent_output",
      usage: { inputTokens: 10 },
    });
  });

  it.each([
    [{ ...receipt, input_tokens: "10" }, "invalid_token_count"],
    [
      { ...receipt, input_tokens_details: { cached_tokens: 11 } },
      "cached_input_exceeds_total",
    ],
    [
      { ...receipt, output_tokens_details: { reasoning_tokens: 4 } },
      "reasoning_exceeds_output",
    ],
    [{ ...receipt, output_tokens: 2201 }, "output_limit_exceeded"],
  ])("retains invalid receipt category %s", async (usage, usageFailure) => {
    expect(await scripted([terminal({ usage })])).toMatchObject({
      outcome: "invalid_output",
      responseAccounting: { usageReceipt: "invalid", usageFailure },
      usage: { state: "invalid" },
    });
  });

  it("preserves absent receipt and unresolved pricing without inventing counts", async () => {
    expect(await scripted([progress, terminal({ usage: null })])).toMatchObject(
      {
        outcome: "ok",
        usage: { state: "unknown" },
        responseAccounting: {
          usageReceipt: "absent",
          pricingAttribution: "unresolved",
        },
      },
    );
  });

  it.each([
    { service_tier: "priority" },
    {
      usage: {
        ...receipt,
        input_tokens_details: { cached_tokens: 2, cache_write_tokens: 5 },
      },
    },
  ])("preserves valid counts with unresolved price for %s", async (fields) => {
    const result = await scripted([terminal(fields)]);
    expect(result).toMatchObject({
      outcome: "ok",
      usage: { state: "known", outputTokens: 3 },
      responseAccounting: { pricingAttribution: "unresolved" },
    });
    expect(result.usage).not.toHaveProperty("estimatedMicroUsd");
  });

  it("preserves terminal usage when proposal JSON or schema fails", async () => {
    for (const text of ["{", "{}"]) {
      const result = await scripted([
        terminal({
          output: [{ ...message, content: [{ type: "output_text", text }] }],
        }),
      ]);
      expect(result).toMatchObject({
        diagnostic: "invalid_proposal",
        usage: { state: "known", inputTokens: 10 },
      });
    }
  });
});

describe("terminal application-event boundary", () => {
  const next = event("response.future", 13, {
    model: "private fixture identity",
    delta: "Private trailing text",
    usage: { input_tokens: 999, output_tokens: 100 },
  });
  const marker = "data: [DONE]\n\n";
  it.each([
    ["completed, same chunk", "completed", [terminal() + next]],
    ["completed, separate chunks", "completed", [terminal(), next]],
    [
      "failed, fragmented",
      "failed",
      [
        terminal({}, "failed").slice(0, -1),
        "\n" + next.slice(0, 31),
        next.slice(31),
      ],
    ],
    [
      "incomplete, separate chunks",
      "incomplete",
      [terminal({}, "incomplete"), next],
    ],
  ] as const)(
    "rejects unknown application data after %s and keeps the original receipt",
    async (_label, status, parts) => {
      const cancel = vi.fn();
      const transport = vi
        .fn<typeof fetch>()
        .mockResolvedValue(response([...parts], true, cancel));
      const result = await run(transport);
      expect(result).toMatchObject({
        outcome: "invalid_output",
        diagnostic: "stream_after_terminal",
        httpStatus: 200,
        responseConfirmed: true,
        providerCompleted: status === "completed",
        proposalSchemaValid: null,
        responseValidity: "unknown",
        transportSubmissions: 1,
        retryCount: 0,
        streaming: { providerStatus: status, streamClosed: null },
        responseAccounting: {
          returnedModelId: "gpt-6-luna",
          modelIdentity: "exact_match",
          usageReceipt: "valid",
          pricingAttribution: "profile_rates",
        },
        usage: {
          state: "known",
          inputTokens: 10,
          outputTokens: 3,
          cachedInputTokens: 2,
          reasoningTokens: 1,
        },
      });
      expect(
        result.observations.filter(
          ({ event }) => event === "terminal_response",
        ),
      ).toHaveLength(1);
      expect(
        result.observations.some(
          ({ event }) => event === "proposal_schema_checked",
        ),
      ).toBe(false);
      expect(JSON.stringify(result)).not.toContain("Private trailing text");
      expect(cancel).toHaveBeenCalledOnce();
      expect(transport).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ["metadata", progress],
    [
      "reasoning",
      event("response.reasoning_summary_text.delta", 13, {
        item_id: "rs_test",
        output_index: 0,
        summary_index: 0,
        delta: "Private trailing reasoning",
      }),
    ],
    [
      "provider error",
      event("error", 13, {
        code: "server_error",
        message: "Private trailing error",
        param: null,
      }),
    ],
    [
      "output item",
      event("response.output_item.done", 13, {
        output_index: 1,
        item: message,
      }),
    ],
  ] as const)(
    "rejects trailing %s at the same boundary, regardless of sequence",
    async (_label, trailing) => {
      expect(await scripted([terminal(), trailing])).toMatchObject({
        diagnostic: "stream_after_terminal",
        providerCompleted: true,
        proposalSchemaValid: null,
      });
    },
  );

  it.each([
    ["completed", "completed"],
    ["failed", "failed"],
    ["incomplete", "incomplete"],
    ["completed", "failed"],
    ["failed", "completed"],
    ["incomplete", "completed"],
  ] as const)(
    "keeps terminal %s authoritative after trailing terminal %s",
    async (first, second) => {
      const later = terminal(
        {
          model: "gpt-4.1-mini-2025-04-14",
          usage: { input_tokens: 99, output_tokens: 2 },
        },
        second,
        13,
      );
      const result = await scripted([
        terminal({ service_tier: "priority" }, first) + later,
      ]);
      expect(result).toMatchObject({
        outcome: "invalid_output",
        diagnostic: "stream_after_terminal",
        proposalSchemaValid: null,
        streaming: { providerStatus: first },
        responseAccounting: {
          returnedModelId: "gpt-6-luna",
          usageReceipt: "valid",
          pricingAttribution: "unresolved",
        },
        usage: { inputTokens: 10, outputTokens: 3 },
      });
      expect(result.usage).not.toHaveProperty("estimatedMicroUsd");
      expect(
        result.observations.filter(
          ({ event }) => event === "terminal_response",
        ),
      ).toHaveLength(1);
    },
  );

  it.each([
    ["clean EOF", ""],
    ["non-dispatched comments", ": keep-alive\r\n\r\n"],
    ["optional marker with comments", ": before\n\n" + marker + ": after\n\n"],
  ] as const)(
    "accepts %s after one completed terminal",
    async (_label, framing) => {
      expect(await scripted([terminal(), framing])).toMatchObject({
        outcome: "ok",
        providerCompleted: true,
        proposalSchemaValid: true,
        streaming: { providerStatus: "completed", streamClosed: true },
      });
    },
  );

  it.each([
    ["premature marker", [marker, terminal()], "stream_framing"],
    [
      "misnamed marker",
      [terminal(), "event: response.future\n" + marker],
      "stream_framing",
    ],
    [
      "repeated marker",
      [terminal() + marker + marker],
      "stream_after_terminal",
    ],
    [
      "application event after marker",
      [terminal() + marker, next],
      "stream_after_terminal",
    ],
  ] as const)("rejects %s", async (_label, parts, diagnostic) => {
    expect(await scripted([...parts])).toMatchObject({
      outcome: "invalid_output",
      diagnostic,
      proposalSchemaValid: null,
    });
  });

  it("keeps a terminal provider error bounded even with a completed response queued", async () => {
    const error = event("error", 0, {
      code: "server_error",
      message: "Private provider error",
      param: null,
    });
    const cancel = vi.fn();
    const result = await run(async () =>
      response([error + terminal()], true, cancel),
    );
    expect(result).toMatchObject({
      outcome: "provider_unavailable",
      diagnostic: "stream_provider_error",
      proposalSchemaValid: null,
      streaming: { providerStatus: "error", streamClosed: null },
      usage: { state: "unknown" },
    });
    expect(JSON.stringify(result)).not.toContain("Private provider error");
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("ignores additive pre-terminal fields and still rejects an invalid terminal proposal", async () => {
    const future = event("response.future", 0, {
      type_hint: "function_call",
      delta: proposal,
      usage: receipt,
    });
    const result = await scripted([
      future,
      terminal({
        output: [
          { ...message, content: [{ type: "output_text", text: "{}" }] },
        ],
      }),
    ]);
    expect(result).toMatchObject({
      outcome: "invalid_output",
      diagnostic: "invalid_proposal",
      proposalSchemaValid: false,
      providerCompleted: true,
      usage: { inputTokens: 10 },
    });
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("standalone streaming deadline", () => {
  const fakeClock = () =>
    vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });

  it("does not prepare or submit after pre-entry cancellation", async () => {
    const prepare = vi.fn(() => context);
    const transport = vi.fn<typeof fetch>();
    expect(
      await run(transport, { signal: AbortSignal.abort(), prepare }),
    ).toMatchObject({
      outcome: "cancelled",
      adapterEntries: 0,
      transportSubmissions: 0,
    });
    expect(prepare).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it("checks the same monotonic deadline immediately before submission", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    const transport = vi.fn<typeof fetch>();
    let reads = 0;
    const result = await runDiscoveryDiagnostic({
      get apiKey() {
        if (++reads === 3) clock.mockReturnValue(diagnosticDeadlineMs);
        return "synthetic-private-key";
      },
      signal: new AbortController().signal,
      profile: lunaDiscoveryProfile,
      observationMode: "streaming",
      prepare: () => context,
      transport,
    });
    expect(result).toMatchObject({
      outcome: "timeout",
      diagnostic: "model_deadline",
      adapterEntries: 1,
      lastStage: "adapter_entered",
      transportSubmissions: 0,
      transportEntered: false,
      responseConfirmed: false,
      usage: { state: "unknown" },
      retryCount: 0,
    });
    expect(
      result.observations.some(({ event }) => event === "http_submitted"),
    ).toBe(false);
    expect(transport).not.toHaveBeenCalled();
  });

  it.each(["deadline", "cancellation"] as const)(
    "fences submission when %s occurs while preparing context",
    async (stop) => {
      const clock = vi.spyOn(performance, "now").mockReturnValue(0);
      const controller = new AbortController();
      const transport = vi.fn<typeof fetch>();
      const result = await run(transport, {
        signal: controller.signal,
        prepare() {
          if (stop === "deadline") clock.mockReturnValue(diagnosticDeadlineMs);
          else controller.abort();
          return context;
        },
      });
      expect(result).toMatchObject({
        outcome: stop === "deadline" ? "timeout" : "cancelled",
        diagnostic:
          stop === "deadline" ? "model_deadline" : "external_cancellation",
        adapterEntries: 0,
        transportSubmissions: 0,
        transportEntered: false,
        responseConfirmed: false,
        usage: { state: "unknown" },
        retryCount: 0,
      });
      expect(
        result.observations.some(({ event }) => event === "http_submitted"),
      ).toBe(false);
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it.each(["deadline", "cancellation"] as const)(
    "fences submission when %s occurs during the adapter-entry observation",
    async (stop) => {
      const clock = vi.spyOn(performance, "now").mockReturnValue(0);
      const controller = new AbortController();
      const observations =
        discoveryDiagnosticMeasurementsSchema.shape.observations.element;
      const parse = observations.safeParse.bind(observations);
      vi.spyOn(observations, "safeParse").mockImplementation((input) => {
        const parsed = parse(input);
        if (parsed.success && parsed.data.event === "adapter_entered") {
          if (stop === "deadline") clock.mockReturnValue(diagnosticDeadlineMs);
          else controller.abort();
        }
        return parsed;
      });
      const transport = vi.fn<typeof fetch>();
      const result = await run(transport, { signal: controller.signal });
      expect(result).toMatchObject({
        outcome: stop === "deadline" ? "timeout" : "cancelled",
        diagnostic:
          stop === "deadline" ? "model_deadline" : "external_cancellation",
        adapterEntries: 1,
        lastStage: "adapter_entered",
        transportSubmissions: 0,
        transportEntered: false,
        responseConfirmed: false,
        usage: { state: "unknown" },
        retryCount: 0,
      });
      expect(
        result.observations.some(({ event }) => event === "http_submitted"),
      ).toBe(false);
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it.each(["deadline", "cancellation"] as const)(
    "enters transport before its observation can trigger %s",
    async (stop) => {
      const clock = vi.spyOn(performance, "now").mockReturnValue(1);
      const controller = new AbortController();
      const deadline = createDiscoveryModelDeadline(
        controller.signal,
        diagnosticDeadlineMs,
        discoveryAbort.model_deadline,
        0,
      );
      const submission = { at: null as number | null };
      const entry = vi.fn(() => ({
        now: performance.now(),
        aborted: deadline.signal.aborted,
      }));
      const transport = vi.fn<typeof fetch>(async () => {
        entry();
        return response(frames);
      });
      const observed = vi.fn();
      try {
        const result = await observeDiscoveryStream({
          apiKey: "synthetic-private-key",
          profile: resolveOpenAiProfile("discovery", lunaDiscoveryProfile),
          body: "{}",
          signal: deadline.signal,
          transport,
          isActive: deadline.isActive,
          submission,
          observe(stage, _details, observedAt) {
            if (stage !== "http_submitted") return;
            observed(transport.mock.calls.length, observedAt);
            if (stop === "deadline")
              clock.mockReturnValue(diagnosticDeadlineMs);
            else controller.abort();
          },
          rememberAccounting: vi.fn(),
        });
        expect(result).toMatchObject({ ok: false, category: "cancelled" });
        expect(entry).toHaveReturnedWith({ now: 1, aborted: false });
        expect(observed.mock.calls).toEqual([[1, 1]]);
        expect(submission.at).toBe(1);
        expect(transport).toHaveBeenCalledOnce();
      } finally {
        deadline.close();
      }
    },
  );

  it.each(["synchronous exception", "asynchronous rejection"] as const)(
    "counts one actual transport entry on %s and preserves unknown usage",
    async (kind) => {
      const clock = vi.spyOn(performance, "now").mockReturnValue(10);
      const transport = vi.fn<typeof fetch>(() => {
        clock.mockReturnValue(35);
        const failure = new Error("Private transport failure");
        if (kind === "synchronous exception") throw failure;
        return Promise.reject(failure);
      });
      const result = await run(transport);
      expect(result).toMatchObject({
        outcome: "provider_unavailable",
        diagnostic: "transport_failure",
        adapterEntries: 1,
        transportSubmissions: 1,
        transportEntered: true,
        responseConfirmed: false,
        httpStatus: null,
        providerCompleted: null,
        retryCount: 0,
        usage: { state: "unknown" },
        durationsMs: { submissionToHeaders: null },
      });
      expect(
        result.observations.filter(({ event }) => event === "http_submitted"),
      ).toEqual([{ event: "http_submitted", elapsedMs: 0 }]);
      expect(transport).toHaveBeenCalledOnce();
      expect(JSON.stringify(result)).not.toContain("Private transport failure");
    },
  );

  it("counts actual entry and keeps header timing when submission observation fails", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(20);
    const observations =
      discoveryDiagnosticMeasurementsSchema.shape.observations.element;
    const parse = observations.safeParse.bind(observations);
    vi.spyOn(observations, "safeParse").mockImplementation((input) => {
      const parsed = parse(input);
      if (parsed.success && parsed.data.event === "http_submitted")
        throw new Error("Private observation failure");
      return parsed;
    });
    const transport = vi.fn<typeof fetch>(async () => {
      clock.mockReturnValue(47);
      return response(frames);
    });
    const result = await run(transport);
    expect(result).toMatchObject({
      outcome: "ok",
      transportSubmissions: 1,
      transportEntered: true,
      responseConfirmed: true,
      durationsMs: { submissionToHeaders: 27 },
      retryCount: 0,
    });
    expect(
      result.observations.some(({ event }) => event === "http_submitted"),
    ).toBe(false);
    expect(transport).toHaveBeenCalledOnce();
  });

  it("bounds headers that ignore the signal and cancels a late body", async () => {
    fakeClock();
    const headers = deferred<Response>();
    const transport = vi.fn<typeof fetch>().mockReturnValue(headers.promise);
    const pending = run(transport);
    await vi.advanceTimersByTimeAsync(diagnosticDeadlineMs);
    const result = await pending;
    expect(result).toMatchObject({
      outcome: "timeout",
      diagnostic: "model_deadline",
      lastStage: "http_submitted",
      httpStatus: null,
    });
    expect(transport.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    const before = JSON.stringify(result);
    const cancel = vi.fn();
    headers.resolve(response(frames, true, cancel));
    await vi.advanceTimersByTimeAsync(0);
    expect(cancel).toHaveBeenCalledOnce();
    expect(JSON.stringify(result)).toBe(before);
  });

  it.each([
    ["headers only", [], "http_headers"],
    ["partial frame", [progress.slice(0, -1)], "http_body_started"],
    ["first text", [progress, empty, delta], "first_output_text"],
    [
      "done text waiting for terminal",
      [progress, delta, done],
      "output_text_done",
    ],
    ["terminal waiting for EOF", [terminal()], "provider_metadata_checked"],
  ] as const)(
    "cancels the reader after %s without losing confirmed observations",
    async (_name, chunks, lastStage) => {
      fakeClock();
      const cancel = vi.fn();
      const pending = run(async () => response([...chunks], true, cancel));
      await vi.advanceTimersByTimeAsync(diagnosticDeadlineMs);
      const result = await pending;
      expect(result).toMatchObject({
        outcome: "timeout",
        diagnostic: "body_deadline",
        lastStage,
        transportSubmissions: 1,
        streaming: { streamClosed: null },
        usage: {
          state:
            lastStage === "provider_metadata_checked" ? "known" : "unknown",
        },
      });
      expect(cancel).toHaveBeenCalledOnce();
    },
  );

  it("bounds a non-cooperative body reader and suppresses late completion", async () => {
    fakeClock();
    const body = response([], true);
    const reader = body.body!.getReader();
    const late = deferred<Awaited<ReturnType<typeof reader.read>>>();
    vi.spyOn(body.body!, "getReader").mockReturnValue(reader);
    vi.spyOn(reader, "read").mockReturnValue(late.promise);
    const cancel = vi
      .spyOn(reader, "cancel")
      .mockReturnValue(new Promise(() => {}));
    const pending = run(async () => body);
    await vi.advanceTimersByTimeAsync(diagnosticDeadlineMs);
    const result = await pending;
    expect(result).toMatchObject({
      outcome: "timeout",
      diagnostic: "body_deadline",
      lastStage: "http_headers",
    });
    expect(cancel).toHaveBeenCalledOnce();
    const before = JSON.stringify(result);
    late.resolve({ done: false, value: bytes(frames.join("")) });
    await vi.advanceTimersByTimeAsync(0);
    expect(JSON.stringify(result)).toBe(before);
  });

  it("retains confirmed usage but never accepts validation that overruns the deadline", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    const validate = analyzeTurnResultSchema.safeParse.bind(
      analyzeTurnResultSchema,
    );
    vi.spyOn(analyzeTurnResultSchema, "safeParse").mockImplementationOnce(
      (input) => {
        const result = validate(input);
        clock.mockReturnValue(diagnosticDeadlineMs);
        return result;
      },
    );
    const result = await scripted(frames);
    expect(result).toMatchObject({
      outcome: "timeout",
      diagnostic: "model_deadline",
      proposalSchemaValid: null,
      usage: { state: "known" },
      lastStage: "proposal_validation_started",
    });
  });

  it("handles external cancellation during fragmented framing", async () => {
    fakeClock();
    const controller = new AbortController();
    const cancel = vi.fn();
    const pending = run(
      async () => response([progress, delta.slice(0, -2)], true, cancel),
      { signal: controller.signal },
    );
    await vi.advanceTimersByTimeAsync(1);
    controller.abort();
    expect(await pending).toMatchObject({
      outcome: "cancelled",
      diagnostic: "external_cancellation",
      lastStage: "first_sse_event",
      usage: { state: "unknown" },
    });
    expect(cancel).toHaveBeenCalledOnce();
  });
});
