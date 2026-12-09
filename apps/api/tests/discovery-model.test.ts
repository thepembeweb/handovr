import { describe, expect, it, vi } from "vitest";
import { businessProcessDiscoveryProfile } from "@handovr/discovery";
import type { AnalysisContext } from "@handovr/discovery/runtime";
import {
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

function response(value: unknown, status = "completed") {
  return Response.json({
    status,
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

describe("structured OpenAI discovery adapter", () => {
  it("sends a strict schema derived from Zod, pins the model and separates data and instructions", async () => {
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response(proposal));
    const adapter = openAiDiscoveryModel(
      { apiKey: "fixture", timeoutMs: 500 },
      transport,
    );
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
      { apiKey: "fixture", timeoutMs: 500 },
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
      await openAiDiscoveryModel(
        { apiKey: "fixture", timeoutMs: 500 },
        transport,
      ).analyzeTurn(context, new AbortController().signal),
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
      await openAiDiscoveryModel(
        { apiKey: "fixture", timeoutMs: 500 },
        transport,
      ).analyzeTurn(context, new AbortController().signal),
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

  it("does not invoke transport when cancelled", async () => {
    const transport = vi.fn<typeof fetch>();
    const aborted = new AbortController();
    aborted.abort();
    expect(
      await openAiDiscoveryModel(
        { apiKey: "fixture", timeoutMs: 500 },
        transport,
      ).analyzeTurn(context, aborted.signal),
    ).toEqual({ ok: false, category: "cancelled" });
    expect(transport).not.toHaveBeenCalled();
  });
});
