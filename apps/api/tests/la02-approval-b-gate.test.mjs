import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import process from "node:process";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { qualityRecordStorage } from "../scripts/discovery-quality-storage.mjs";
import { openOfflineApprovalBGate } from "../scripts/la02-approval-b-gate.mjs";
import { prepareReleaseModelPilot } from "../scripts/release-model-pilot-fixtures.mjs";

const sourceSha = "2".repeat(40);
const profileId = "openai-5.4-mini-discovery-v1";
const modelId = "gpt-5.4-mini-2026-03-17";
const countEvidence = "a".repeat(64);
const billingScope = "b".repeat(64);
const time = Date.parse("2026-12-13T18:01:00Z");
const scopes = ["supplier", "incident"].map((name) => ({
  projectId: "project:" + name,
  interviewId: "interview:" + name,
  sessionId: "session:" + name,
}));
const approval = {
  assignment: "M6-C-LA02",
  approval: "B",
  decision: "approved",
  approvalId: "45171ce0-3973-4645-9215-42312eec9a0f",
  sourceSha,
  modelId,
  profileId,
  promptVersion: "business-process-analysis-v3",
  opensAt: "2026-12-13T18:00:00Z",
  closesAt: "2026-12-13T18:30:00Z",
  scopes,
  finances: {
    status: "independently_verified",
    evidenceSha256: "c".repeat(64),
    billingScopeSha256: billingScope,
    observedAt: "2026-12-13T17:59:00Z",
    validUntil: "2026-12-13T18:20:00Z",
    tier: "standard",
    postedUsd: "0.004476235",
    otherCommitmentsUsd: "0.051000000",
    heldReservesUsd: "0.057000000",
  },
};
const protectedEvidence = {
  status: "inspected",
  ownerMatches: true,
  protected: true,
  entries: [
    { principal: "operator", flags: 3, fullControl: true },
    { principal: "system", flags: 3, fullControl: true },
    { principal: "administrators", flags: 3, fullControl: true },
  ],
};
let context;
let temp;
let root;
let ledgerPath;
let storage;
let transports;
let gates;
let fetch;
beforeAll(async () => {
  context = (await prepareReleaseModelPilot()).discovery.context;
});
beforeEach(async () => {
  temp = await realpath(tmpdir());
  root = await mkdtemp(join(temp, "handovr-la02-offline-"));
  const directory = join(root, ".m6-evaluation-records");
  await mkdir(directory, { mode: 0o700 });
  ledgerPath = join(directory, "la02-approval-b.sqlite");
  // The existing storage suite exercises native ACL inspection independently.
  const windows =
    process.platform === "win32" ? async () => protectedEvidence : undefined;
  storage = qualityRecordStorage({ root, windows });
  transports = [];
  gates = new Set();
  fetch = vi.fn(async () => {
    throw new Error("Unexpected network access");
  });
  vi.stubGlobal("fetch", fetch);
});
afterEach(async () => {
  for (const gate of gates) gate.close();
  vi.unstubAllGlobals();
  const resolved = await realpath(root);
  assert.equal(resolved, root);
  assert.equal(dirname(resolved), temp);
  await rm(resolved, { recursive: true, force: true });
  expect(fetch).not.toHaveBeenCalled();
});

const verified = (request) => ({
  kind: "exact_count",
  profileId,
  modelId,
  sourceSha: request.sourceSha,
  scope: request.scope,
  turnId: request.turnId,
  requestSha256: request.requestSha256,
  billingScopeSha256: request.billingScopeSha256,
  evidenceSha256: countEvidence,
  inputTokens: 4_250,
});
const turn = (caller = 0, slot = 1) => {
  const data = globalThis.structuredClone(context);
  data.data.currentTurn.id = "turn:" + caller + ":" + slot;
  return { scope: scopes[caller], context: data };
};
const withFinances = (overrides) => ({
  ...approval,
  finances: { ...approval.finances, ...overrides },
});
function readReservations() {
  const db = new DatabaseSync(ledgerPath, { readOnly: true });
  try {
    const window = db.prepare("SELECT reserved_nano_usd FROM approval").get();
    const slots = db
      .prepare(
        "SELECT caller, request_digest, proof_digest, input_tokens, reserved_nano_usd FROM reservations ORDER BY caller",
      )
      .all();
    return { window, slots };
  } finally {
    db.close();
  }
}
async function openGate(options = {}) {
  const submitScripted = vi.fn(async ({ body, requestSha256 }) => {
    // A separate connection must see the commit before the transport is entered.
    expect(
      readReservations().slots.some(
        (row) => row.request_digest === requestSha256,
      ),
    ).toBe(true);
    transports.push(requestSha256);
    return JSON.parse(body);
  });
  const gate = await openOfflineApprovalBGate({
    storage,
    approval,
    sourceSha,
    verifyInput: async (request) => verified(request),
    submitScripted,
    now: () => time,
    initialize: true,
    ...options,
  });
  gates.add(gate);
  return gate;
}

describe("offline LA02 Approval B admission", () => {
  it("reserves the full window and the exact request before sending to the scripted transport", async () => {
    const original = context.data.currentTurn.text;
    const input = turn();
    const verifyInput = vi.fn(async (request) => {
      // An async verifier cannot change the body after its digest was checked.
      input.context.data.currentTurn.text = "altered after serialization";
      expect(request.requestSha256).toBe(
        createHash("sha256").update(request.body).digest("hex"),
      );
      return verified(request);
    });
    const gate = await openGate({ verifyInput });
    expect(readReservations()).toEqual({
      window: { reserved_nano_usd: 130_875_000 },
      slots: [],
    });
    const sent = await gate.submit(input);
    expect(sent).toMatchObject({
      model: modelId,
      service_tier: "default",
      max_output_tokens: 2_200,
      store: false,
      tools: [],
      reasoning: { effort: "none" },
      text: { format: { strict: true } },
    });
    expect(sent).not.toHaveProperty("stream");
    expect(JSON.parse(sent.input[0].content).currentTurn.text).toBe(original);
    expect(readReservations().slots).toEqual([
      {
        caller: 0,
        request_digest: verifyInput.mock.calls[0][0].requestSha256,
        proof_digest: countEvidence,
        input_tokens: 4_250,
        reserved_nano_usd: 13_087_500,
      },
    ]);
  });

  it.each([
    ["an absent count", () => null],
    [
      "an ordinary tokenizer estimate",
      (r) => ({ ...verified(r), kind: "local_estimate" }),
    ],
    [
      "a count over the ceiling",
      (r) => ({ ...verified(r), inputTokens: 4_251 }),
    ],
    [
      "different serialized bytes",
      (r) => ({ ...verified(r), requestSha256: "f".repeat(64) }),
    ],
    ["a different turn", (r) => ({ ...verified(r), turnId: "turn:another" })],
    ["a different caller scope", (r) => ({ ...verified(r), scope: scopes[1] })],
    ["a different model", (r) => ({ ...verified(r), modelId: "other-model" })],
    [
      "a different source",
      (r) => ({ ...verified(r), sourceSha: "3".repeat(40) }),
    ],
    [
      "a different billing scope",
      (r) => ({ ...verified(r), billingScopeSha256: "d".repeat(64) }),
    ],
  ])(
    "rejects %s before allocating a request slot",
    async (_label, verifyInput) => {
      const gate = await openGate({ verifyInput });
      await expect(gate.submit(turn())).rejects.toThrow("Verified input count");
      expect(readReservations().slots).toEqual([]);
      expect(transports).toEqual([]);
    },
  );

  it.each([
    ["Approval A", { ...approval, approval: "A" }],
    ["an unverified budget", withFinances({ status: "unknown" })],
    ["an unverified tier", withFinances({ tier: "assumed" })],
    [
      "stale financial evidence",
      withFinances({ validUntil: approval.opensAt }),
    ],
    ["protected money", withFinances({ heldReservesUsd: "0.056999999" })],
    [
      "one nanodollar over the ceiling",
      withFinances({ otherCommitmentsUsd: "0.057648766" }),
    ],
    ["a reused caller scope", { ...approval, scopes: [scopes[0], scopes[0]] }],
  ])(
    "fails closed for %s before initializing a ledger",
    async (_label, invalid) => {
      await expect(openGate({ approval: invalid })).rejects.toThrow(
        "Approval B",
      );
      expect(transports).toEqual([]);
    },
  );

  it("fits exactly at the cumulative cash ceiling and rejects an unapproved scope before counting", async () => {
    const verifyInput = vi.fn(async (request) => verified(request));
    const gate = await openGate({
      approval: withFinances({ otherCommitmentsUsd: "0.057648765" }),
      verifyInput,
    });
    const input = turn();
    input.scope = { ...input.scope, sessionId: "another-session" };
    await expect(gate.submit(input)).rejects.toThrow("outside the approved");
    expect(verifyInput).not.toHaveBeenCalled();
    expect(readReservations().window.reserved_nano_usd).toBe(130_875_000);
  });

  it("enforces five slots per caller and ten across independent ledger connections", async () => {
    const first = await openGate();
    const second = await openGate({ initialize: false });
    await Promise.all(
      Array.from({ length: 5 }, (_, index) => first.submit(turn(0, index + 1))),
    );
    await expect(second.submit(turn(0, 6))).rejects.toThrow("request limit");
    await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        second.submit(turn(1, index + 1)),
      ),
    );
    await expect(first.submit(turn(1, 6))).rejects.toThrow("request limit");
    const { slots } = readReservations();
    expect(slots).toHaveLength(10);
    expect(slots.reduce((sum, slot) => sum + slot.reserved_nano_usd, 0)).toBe(
      130_875_000,
    );
    expect(transports).toHaveLength(10);
  });

  it("keeps an uncertain submission charged across restart and rejects both replay forms", async () => {
    const submitScripted = vi.fn(async () => {
      throw new Error("Unknown scripted disposition");
    });
    const first = await openGate({ submitScripted });
    await expect(first.submit(turn())).rejects.toThrow(
      "Unknown scripted disposition",
    );
    expect(submitScripted).toHaveBeenCalledOnce();
    first.close();
    gates.delete(first);
    const reopened = await openGate({ initialize: false });
    await expect(reopened.submit(turn())).rejects.toThrow("already reserved");
    const changedBody = turn();
    changedBody.context.data.currentTurn.text +=
      " A later repeat of the same turn.";
    await expect(reopened.submit(changedBody)).rejects.toThrow(
      "already reserved",
    );
    expect(readReservations().slots).toHaveLength(1);
    expect(transports).toEqual([]);
  });

  it("allows only one competing admission of the same turn", async () => {
    const first = await openGate();
    const second = await openGate({ initialize: false });
    const results = await Promise.allSettled([
      first.submit(turn()),
      second.submit(turn()),
    ]);
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(
      1,
    );
    expect(readReservations().slots).toHaveLength(1);
    expect(transports).toHaveLength(1);
  });

  it("stops before transport when the reservation cannot be committed", async () => {
    const gate = await openGate();
    const writer = new DatabaseSync(ledgerPath);
    writer.exec("BEGIN IMMEDIATE");
    try {
      await expect(gate.submit(turn())).rejects.toThrow();
      expect(transports).toEqual([]);
      expect(readReservations().slots).toEqual([]);
    } finally {
      writer.exec("ROLLBACK");
      writer.close();
    }
  });

  it("keeps the committed reservation when the approval expires before transport", async () => {
    let currentTime = time;
    let counted = false;
    const gate = await openGate({
      now: () => {
        if (counted)
          globalThis.queueMicrotask(() => {
            currentTime = Date.parse(approval.closesAt);
          });
        return currentTime;
      },
      verifyInput: async (request) => {
        counted = true;
        return verified(request);
      },
    });
    await expect(gate.submit(turn())).rejects.toThrow(
      "outside its verified window",
    );
    expect(readReservations().slots).toHaveLength(1);
    expect(transports).toEqual([]);
  });

  it("rejects a turn identity that diverges during serialization", async () => {
    const verifyInput = vi.fn(async (request) => verified(request));
    const gate = await openGate({ verifyInput });
    const input = turn();
    input.context.data.toJSON = function () {
      return {
        ...this,
        currentTurn: { ...this.currentTurn, id: "turn:foreign" },
      };
    };
    await expect(gate.submit(input)).rejects.toThrow(
      "serialized request does not match",
    );
    expect(verifyInput).not.toHaveBeenCalled();
    expect(readReservations().slots).toEqual([]);
    expect(transports).toEqual([]);
  });
  it("blocks a reservation when the durable window reserve disappears after opening", async () => {
    const gate = await openGate();
    const writer = new DatabaseSync(ledgerPath);
    try {
      writer.exec("DELETE FROM approval");
    } finally {
      writer.close();
    }
    await expect(gate.submit(turn())).rejects.toThrow(
      "different approval or reserve",
    );
    expect(readReservations().slots).toEqual([]);
    expect(transports).toEqual([]);
  });

  it("blocks transport when cancellation races the authoritative count", async () => {
    const controller = new globalThis.AbortController();
    const gate = await openGate({
      verifyInput: () => {
        controller.abort();
        throw new Error("Verifier stopped after cancellation");
      },
    });
    await expect(
      gate.submit({ ...turn(), signal: controller.signal }),
    ).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(readReservations().slots).toEqual([]);
    expect(transports).toEqual([]);
  });

  it("cannot silently create a missing ledger or replace the stored approval", async () => {
    await expect(openGate({ initialize: false })).rejects.toThrow();
    await openGate();
    await expect(openGate()).rejects.toThrow();
    await expect(
      openGate({
        initialize: false,
        approval: {
          ...approval,
          approvalId: "2f1dbe9d-1661-4231-aa76-b8d1bc4c3791",
        },
      }),
    ).rejects.toThrow("different approval");
    expect(readReservations().slots).toEqual([]);
  });
});
