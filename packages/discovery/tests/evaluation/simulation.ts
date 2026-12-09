import { interviewSchema, type ConversationTurn } from "@handovr/contracts";
import { SimulatedDiscoveryRepository } from "../../src/simulated-repository.js";
import type { DiscoveryTurnRequest } from "../../src/runtime.js";

export function simulation(
  name = "test",
  objective = "Document a generic process.",
  consented = true,
) {
  const instant = Date.parse("2026-12-08T09:00:00Z");
  let clock = instant + 1000;
  const now = () => clock;
  const at = new Date(instant).toISOString();
  const projectId = "project:" + name;
  const interviewId = "interview:" + name;
  const scope = { projectId, interviewId };
  const sessionId = "synthetic-session-" + name;
  const participantId = "participant:" + name;
  const liveUntil = instant + 180_000;
  const repo = new SimulatedDiscoveryRepository(now);
  const interview = interviewSchema.parse({
    ...scope,
    id: interviewId,
    participantId,
    revision: 1,
    status: consented ? "active" : "awaiting_consent",
    consentStatus: consented ? "granted" : "pending",
    consentDisclosureVersion: "v1",
    ...(consented
      ? {
          consentRecord: {
            participantId,
            interviewId,
            scopeAccepted: true,
            disclosureVersion: "v1",
            consentedAt: at,
            revision: 0,
          },
          startedAt: at,
        }
      : {}),
    providerCall: {
      provider: "twilio",
      callId: "synthetic-call-" + name,
      sessionId,
    },
    invitation: {
      id: "invitation:" + name,
      participantId,
      interviewId,
      expiresAt: at,
      failedAttempts: 0,
      isLocked: false,
    },
    defaultDurationSeconds: 180,
    maxDurationSeconds: 180,
    createdAt: at,
    updatedAt: at,
  });
  repo.addInterview(
    {
      project: {
        id: projectId,
        name,
        objective: { statement: objective, successCriteria: [] },
        status: "active",
        discoveryProfileId: "business-process-v1",
        creatorId: "user:fixture",
        participants: [],
        revision: 0,
        createdAt: at,
        updatedAt: at,
      },
      interview,
      discovery: {
        ...scope,
        profileId: "business-process-v1",
        profileVersion: "1",
        assessments: [],
        coverageScore: 0,
        revision: 0,
        updatedAt: at,
      },
      turns: [],
      claims: [],
      gaps: [],
      contradictions: [],
    },
    liveUntil,
  );
  let sequence = 0;
  const makeTurn = (
    text: string,
  ): Omit<DiscoveryTurnRequest, "turnId"> & { turn: ConversationTurn } => {
    clock += 1000;
    sequence++;
    return {
      ...scope,
      sessionId,
      expectedInterviewRevision: 1,
      idempotencyKey: "synthetic-operation-" + sequence,
      turn: {
        ...scope,
        id: "turn:synthetic-" + sequence,
        sequence,
        timestamp: new Date(now()).toISOString(),
        role: "user",
        finalTranscript: true,
        text,
        interrupted: false,
      },
    };
  };
  function admit(text: string): DiscoveryTurnRequest {
    const result = repo.admitTurn(makeTurn(text));
    if (!result.ok) throw new Error("Fixture admission failed: " + result.code);
    return result.value;
  }
  function snapshot() {
    const result = repo.inspect(scope);
    if (!result) throw new Error("Synthetic scope is missing");
    return result;
  }
  let ids = 0;
  return {
    repo,
    scope,
    sessionId,
    liveUntil,
    now,
    makeTurn,
    admit,
    snapshot,
    advance: (ms: number) => {
      clock += ms;
    },
    generateId: (prefix: string) => prefix + ":synthetic-" + ++ids,
  };
}
