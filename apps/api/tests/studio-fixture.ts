import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import type { FastifyInstance } from "fastify";
import { WebSocket } from "ws";
import { z } from "zod";
import { domainIdSchema } from "@handovr/contracts";
import type { DiscoveryAnalysisModel } from "@handovr/discovery/runtime";
import { buildApp } from "../src/app.js";
import type { ArtifactGenerationModel } from "../src/discovery/artifact-context.js";
import { generationDispatchPath } from "../src/discovery/generation-dispatch.js";
import { emptyArtifactSynthesis } from "../src/discovery/artifact-preparation.js";
import { provisionManager } from "../src/studio/auth.js";
import { migrateStudio } from "../src/voice/operators.js";
import { openVoicePool } from "../src/voice/postgres.js";
import { canonicalStreamUrl } from "../src/voice/protocol.js";
import {
  config,
  origin,
  setup,
  sid,
  signature,
  signedForm,
} from "./voice-fixtures.js";

export const studioOrigin = "http://127.0.0.1:4300";
export const processText =
  "Procurement checks SAP for duplicates. Finance verifies supplier banking details.";
export const exceptionText =
  "Emergency supplier activation requires both Finance and Procurement approval. Emergency supplier approval expires after 30 days.";
export const competingText =
  "Emergency supplier approval expires after 45 days.";
export const followUp = "Who checks when emergency approval expires?";
const facts = [
  { type: "process_step", statement: "Procurement checks SAP for duplicates." },
  {
    type: "process_step",
    statement: "Finance verifies supplier banking details.",
  },
  {
    type: "business_rule",
    statement:
      "Emergency supplier activation requires both Finance and Procurement approval.",
  },
  {
    type: "business_rule",
    statement: "Emergency supplier approval expires after 30 days.",
  },
  { type: "business_rule", statement: competingText },
] as const;

const analysis: DiscoveryAnalysisModel = {
  modelId: "scripted",
  async analyzeTurn({ data }) {
    const turn = data.currentTurn;
    const matches = facts.filter((fact) => turn.text.includes(fact.statement));
    const newClaims = matches.map((fact, index) => ({
      ...fact,
      proposalRef: "proposal:fact-" + index,
      sourceTurnIds: [turn.id],
      confidence: 0.86,
    }));
    const exceptions = turn.text === exceptionText;
    const previousExpiry = data.claims.find(
      (claim) => claim.statement === facts[3].statement,
    );
    return {
      ok: true,
      value: {
        newClaims,
        confirmedClaimIds: [],
        resolvedGaps: [],
        potentialContradictions:
          turn.text === competingText && previousExpiry
            ? [
                {
                  claimRefs: [previousExpiry.id, "proposal:fact-0"],
                  description:
                    "Competing emergency approval expiry periods of 30 and 45 days.",
                },
              ]
            : [],
        newGaps: exceptions
          ? [
              {
                dimensionId: "ownership",
                description: "Expiry enforcement ownership is unknown.",
                followUpQuestion: followUp,
                suggestedPriority: "critical",
                relatedClaimRefs: ["proposal:fact-1"],
              },
            ]
          : [],
        coverageUpdates: matches.length
          ? [
              {
                dimensionId: exceptions ? "rules" : "activities",
                state: "addressed",
                evidenceTurnIds: [turn.id],
              },
            ]
          : [],
        proposedNextAction: "ask_follow_up",
        spokenResponse: followUp,
      },
      usage: { inputTokens: 31, outputTokens: 14 },
    };
  },
};

const simpleClaim = z.object({
  id: domainIdSchema,
  statement: z.string(),
  type: z.string(),
});
export const synthesis: ArtifactGenerationModel = {
  modelId: "scripted",
  async generate(context) {
    const parsed = z
      .object({ eligibleClaims: z.array(simpleClaim) })
      .parse(JSON.parse(context.json));
    const proposal = emptyArtifactSynthesis();
    const support = (id: string) => ({
      support: "direct" as const,
      sourceClaimIds: [id],
    });
    if (parsed.eligibleClaims.length)
      proposal.document.sections = parsed.eligibleClaims.map((claim) => ({
        content: claim.statement,
        ...support(claim.id),
      }));
    proposal.rules.rules = parsed.eligibleClaims
      .filter((claim) => claim.type === "business_rule")
      .map((claim, index) => ({
        id: "rule:item-" + index,
        obligation: claim.statement,
        conditions: [],
        exceptions: [],
        thresholds: [],
        executable: false,
        ...support(claim.id),
      }));
    const steps = parsed.eligibleClaims.filter(
      (claim) => claim.type === "process_step",
    );
    proposal.workflow.nodes = steps.map((claim, index) => ({
      id: "node:step-" + index,
      label: claim.statement.replace(/\.$/, ""),
      kind: "activity",
      ...support(claim.id),
    }));
    if (steps.length >= 2)
      proposal.workflow.edges = [
        {
          id: "edge:order",
          from: "node:step-0",
          to: "node:step-1",
          support: "unknown",
          sourceClaimIds: [],
        },
      ];
    const duplicate = steps.find(
      (claim) => claim.statement === facts[0].statement,
    );
    if (duplicate) {
      proposal.graph.nodes = [
        {
          id: "node:procurement",
          label: "Procurement",
          kind: "team",
          ...support(duplicate.id),
        },
        {
          id: "node:sap",
          label: "SAP",
          kind: "system",
          ...support(duplicate.id),
        },
        {
          id: "node:duplicate-check",
          label: "Check for duplicates",
          kind: "activity",
          ...support(duplicate.id),
        },
      ];
      proposal.graph.edges = [
        {
          id: "edge:uses",
          from: "node:procurement",
          to: "node:sap",
          label: "uses",
          relation: "uses",
          ...support(duplicate.id),
        },
      ];
    }
    return { ok: true, proposal };
  },
};

export async function scratchStudioDatabase(
  environmentUrl = process.env.M1_TEST_DATABASE_URL,
) {
  if (!environmentUrl)
    throw new Error(
      "Set M1_TEST_DATABASE_URL to disposable loopback PostgreSQL",
    );
  const target = new URL(environmentUrl);
  if (
    !["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) ||
    !/^\/handovr_m1(?:_\w+)?$/.test(target.pathname)
  )
    throw new Error("Studio tests require disposable loopback PostgreSQL");
  const admin = openVoicePool(target.toString());
  const name = "handovr_m1_m5_" + randomUUID().replaceAll("-", "");
  try {
    await admin.query("CREATE DATABASE " + name);
  } catch (error) {
    await admin.end();
    throw error;
  }
  target.pathname = "/" + name;
  const url = target.toString();
  const pool = openVoicePool(url);
  return {
    url,
    pool,
    async close() {
      await pool.end();
      try {
        await admin.query("DROP DATABASE " + name);
      } finally {
        await admin.end();
      }
    },
  };
}

export async function studioFixture(port = 0) {
  const db = await scratchStudioDatabase();
  let app: FastifyInstance | undefined;
  const credentials = {
    username: "studio-manager",
    password: randomBytes(24).toString("base64url"),
  };
  const outsider = {
    username: "second-manager",
    password: randomBytes(24).toString("base64url"),
  };
  let modelFailure = false;
  let generationInvocations = 0;
  try {
    await migrateStudio(db.pool);
    const userId = await provisionManager(
      db.pool,
      credentials.username,
      credentials.password,
    );
    const outsiderId = await provisionManager(
      db.pool,
      outsider.username,
      outsider.password,
    );
    app = await buildApp(
      {
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        studio: {
          STUDIO_ORIGIN: studioOrigin,
          DATABASE_URL: db.url,
          INVITATION_TTL_SECONDS: 600,
        },
        voice: {
          ...config,
          DATABASE_URL: db.url,
          VOICE_DISCOVERY_MODE: "durable",
          ARTIFACT_GENERATION_ENABLED: "true",
        },
      },
      async () => {
        throw new Error("The local fixture forbids provider voice requests");
      },
      undefined,
      analysis,
      {
        modelId: "scripted",
        async generate(context, signal) {
          generationInvocations++;
          return modelFailure
            ? { ok: false, code: "invalid_output", responseConfirmed: true }
            : synthesis.generate(context, signal);
        },
      },
    );
    await app.listen({ host: "127.0.0.1", port });
    const server = app;
    return {
      db,
      app: server,
      userId,
      outsiderId,
      credentials,
      outsider,
      get invocations() {
        return generationInvocations;
      },
      failGeneration() {
        modelFailure = true;
      },
      async close() {
        await server.close();
        await db.close();
      },
    };
  } catch (error) {
    await app?.close();
    await db.close();
    throw error;
  }
}

export async function signedInterview(app: FastifyInstance, code: string) {
  const call = sid();
  const form = {
    AccountSid: config.TWILIO_ACCOUNT_SID,
    CallSid: call,
    To: config.TWILIO_PHONE_NUMBER,
  };
  const inbound = await app.inject(signedForm("/api/voice/inbound", form));
  const admission = inbound.body.match(
    /(\/api\/voice\/admission\?step=[a-f0-9-]+)/,
  )?.[1];
  if (!admission)
    throw new Error("Signed admission route did not issue a step");
  const admitted = await app.inject(
    signedForm(admission, { ...form, Digits: code }),
  );
  const consent = admitted.body.match(
    /(\/api\/voice\/consent\?step=[a-f0-9-]+)/,
  )?.[1];
  if (!consent) throw new Error("Invitation did not admit the synthetic call");
  const accepted = await app.inject(
    signedForm(consent, { ...form, Digits: "1" }),
  );
  const binding = accepted.body.match(
    /name="binding" value="([a-f0-9-]+)"/,
  )?.[1];
  if (!binding) throw new Error("Synthetic consent did not authorize Relay");
  const { port } = app.server.address() as AddressInfo;
  const socket = new WebSocket("ws://127.0.0.1:" + port + "/api/voice/stream", {
    headers: {
      "x-twilio-signature": signature(canonicalStreamUrl(origin)),
    },
  });
  const signal = AbortSignal.timeout(12000);
  const next = async () =>
    z
      .object({ type: z.string() })
      .parse(
        JSON.parse(String((await once(socket, "message", { signal }))[0])),
      );
  try {
    await once(socket, "open", { signal });
    const opening = next();
    socket.send(JSON.stringify(setup(call, sid("VX"), binding)));
    if ((await opening).type !== "text") throw new Error("Relay did not start");
    for (const text of [
      processText,
      exceptionText,
      competingText,
      "Please stop the interview.",
    ]) {
      const heard = next();
      socket.send(
        JSON.stringify({
          type: "prompt",
          voicePrompt: text,
          last: true,
          lang: "en-US",
        }),
      );
      if ((await heard).type !== "text")
        throw new Error("No local Relay response");
    }
    if ((await next()).type !== "end") throw new Error("Relay did not close");
    return call;
  } finally {
    socket.terminate();
  }
}

const dispatchStatus = z.object({ status: z.string() });
export async function dispatchArtifacts(app: FastifyInstance) {
  const stop = Date.now() + 10000;
  do {
    const result = await app.inject({
      method: "POST",
      url: generationDispatchPath,
      headers: { authorization: "Bearer " + config.CRON_SECRET },
    });
    if (result.statusCode !== 200)
      throw new Error("Protected artifact dispatch failed");
    const { status } = dispatchStatus.parse(result.json());
    if (status !== "idle") return status;
    await wait(150);
  } while (Date.now() < stop);
  throw new Error("No available generation job after the evidence drain");
}
