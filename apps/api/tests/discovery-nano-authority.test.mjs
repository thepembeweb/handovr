import { nanoDiscoveryProfile, nanoOpenAiModel } from "@handovr/contracts";
import { createDiscoveryExecutor } from "@handovr/discovery/runtime";
import { expect, it, vi } from "vitest";
import {
  blankProposal,
  wireProposal,
} from "../../../packages/discovery/tests/evaluation/scripted-model.ts";
import { simulation } from "../../../packages/discovery/tests/evaluation/simulation.ts";
import { openAiDiscoveryModel } from "../src/discovery/model-adapter.js";

const { AbortController, Response } = globalThis;

function nanoApplication(name) {
  const sim = simulation(name);
  const transport = vi.fn();
  const execute = createDiscoveryExecutor({
    repository: sim.repo,
    model: openAiDiscoveryModel(
      { apiKey: "fixture", profile: nanoDiscoveryProfile },
      transport,
    ),
    now: sim.now,
    generateId: sim.generateId,
  });
  return { ...sim, transport, execute };
}

function forTurn(turnId, extraSource) {
  const proposal = wireProposal({
    ...blankProposal(),
    newClaims: [
      {
        proposalRef: "proposal:step",
        type: "process_step",
        statement: "Finance verifies the invoice.",
        confidence: 0.9,
        sourceTurnIds: extraSource ? [turnId, extraSource] : [turnId],
      },
    ],
  });
  return Response.json({
    status: "completed",
    model: nanoOpenAiModel,
    output: [
      {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: JSON.stringify(proposal) }],
      },
    ],
  });
}

it.each(["missing", "cross-interview"])(
  "rejects %s Nano sources after strict parsing",
  async (source) => {
    const sim = nanoApplication("nano-evidence");
    const foreign = simulation("foreign-scope");
    foreign.admit("Another interview begins.");
    const outsideTurn = foreign.admit("A different team verifies requests.");
    const request = sim.admit("Finance verifies the invoice.");
    sim.transport.mockResolvedValueOnce(
      forTurn(
        request.turnId,
        source === "missing" ? "turn:missing" : outsideTurn.turnId,
      ),
    );
    await expect(
      sim.execute(request, { signal: new AbortController().signal }),
    ).resolves.toMatchObject({ reason: "invalid_evidence" });
    expect(sim.snapshot().claims).toEqual([]);
    expect(sim.transport).toHaveBeenCalledOnce();
  },
);

it("commits a valid Nano proposal and rejects a late proposal after the discovery revision advances", async () => {
  const sim = nanoApplication("nano-revision");
  const earlier = sim.admit("Finance verifies the invoice.");
  const latest = sim.admit("Finance verifies the invoice.");
  const signal = new AbortController().signal;
  const received = Promise.withResolvers();
  const reply = Promise.withResolvers();
  sim.transport
    .mockImplementationOnce(() => {
      received.resolve();
      return reply.promise;
    })
    .mockResolvedValueOnce(forTurn(latest.turnId));
  const pending = sim.execute(earlier, { signal });
  await received.promise;
  await sim.execute(latest, { signal });
  expect(sim.snapshot().claims).toMatchObject([
    { sourceTurnIds: [latest.turnId] },
  ]);
  reply.resolve(forTurn(earlier.turnId));
  await expect(pending).resolves.toMatchObject({ reason: "revision_conflict" });
  expect(sim.snapshot().claims).toMatchObject([
    { sourceTurnIds: [latest.turnId] },
  ]);
  expect(sim.transport).toHaveBeenCalledTimes(2);
});
