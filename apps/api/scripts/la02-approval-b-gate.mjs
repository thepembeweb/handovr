import { createHash } from "node:crypto";
import { lstat, open, realpath } from "node:fs/promises";
import { join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { miniDiscoveryProfile as profileId } from "@handovr/contracts";
import { discoveryPromptVersion } from "@handovr/discovery/runtime";
import { discoveryRequestBody } from "../src/discovery/model-adapter.ts";
import { qualityRecordStorage } from "./discovery-quality-storage.mjs";
import { formatUsdNano, parseUsdNano, usdNano } from "./financial-decimal.mjs";

const modelId = "gpt-5.4-mini-2026-03-17";
const promptVersion = "business-process-analysis-v3";
const inputTokenLimit = 4_250;
const outputTokenLimit = 2_200;
const deadlineMs = 6_500;
const requestsPerCaller = 5;
const totalRequests = 10;
const ceiling = parseUsdNano("0.250000000");
const minimumHold = parseUsdNano("0.057000000");
const requestReserve = parseUsdNano("0.013087500");
const windowReserve = requestReserve * BigInt(totalRequests);
const ledgerName = "la02-approval-b.sqlite";
const digest = (value) => createHash("sha256").update(value).digest("hex");

const sha256 = z.string().regex(/^[a-f0-9]{64}$/u);
const sourceCommit = z.string().regex(/^[a-f0-9]{40}$/u);
const identifier = z.string().min(1).max(256);
const instant = z.string().datetime({ offset: true }).transform(Date.parse);
const scope = z
  .object({
    projectId: identifier,
    interviewId: identifier,
    sessionId: identifier,
  })
  .strict();

const approvalSchema = z
  .object({
    assignment: z.literal("M6-C-LA02"),
    approval: z.literal("B"),
    decision: z.literal("approved"),
    approvalId: z.string().uuid(),
    sourceSha: sourceCommit,
    profileId: z.literal(profileId),
    modelId: z.literal(modelId),
    promptVersion: z.literal(promptVersion),
    opensAt: instant,
    closesAt: instant,
    scopes: z.tuple([scope, scope]),
    finances: z
      .object({
        status: z.literal("independently_verified"),
        evidenceSha256: sha256,
        billingScopeSha256: sha256,
        observedAt: instant,
        validUntil: instant,
        tier: z.literal("standard"),
        postedUsd: usdNano,
        otherCommitmentsUsd: usdNano,
        heldReservesUsd: usdNano,
      })
      .strict(),
  })
  .strict();

const verifiedInputSchema = z
  .object({
    kind: z.enum(["exact_count", "verified_upper_bound"]),
    sourceSha: sourceCommit,
    profileId: z.literal(profileId),
    modelId: z.literal(modelId),
    scope,
    turnId: identifier,
    requestSha256: sha256,
    evidenceSha256: sha256,
    billingScopeSha256: sha256,
    inputTokens: z.number().int().min(1).max(inputTokenLimit),
  })
  .strict();

const scopeKey = ({ projectId, interviewId, sessionId }) =>
  digest(JSON.stringify([projectId, interviewId, sessionId]));

function approvalAt(approval, when) {
  const finances = approval.finances;
  if (
    !Number.isFinite(when) ||
    when < approval.opensAt ||
    when >= approval.closesAt ||
    !Number.isFinite(finances.observedAt) ||
    !Number.isFinite(finances.validUntil) ||
    finances.observedAt > when ||
    when >= finances.validUntil
  )
    throw new Error(
      "Approval B or its financial evidence is outside its verified window.",
    );
}

function checkApproval(value, sourceSha, now) {
  const parsed = approvalSchema.safeParse(value);
  if (!parsed.success || parsed.data.sourceSha !== sourceSha)
    throw new Error(
      "An independently approved Approval B record for this source is required.",
    );
  const approval = parsed.data;
  if (
    !Number.isFinite(approval.opensAt) ||
    !Number.isFinite(approval.closesAt) ||
    ["projectId", "interviewId", "sessionId"].some(
      (key) => approval.scopes[0][key] === approval.scopes[1][key],
    )
  )
    throw new Error("Approval B requires two distinct, valid caller scopes.");
  const { postedUsd, otherCommitmentsUsd, heldReservesUsd } = approval.finances;
  if (
    heldReservesUsd < minimumHold ||
    postedUsd + otherCommitmentsUsd + heldReservesUsd + windowReserve > ceiling
  )
    throw new Error(
      "Approval B spend would exceed the ceiling or use protected holds.",
    );
  approvalAt(approval, now());
  return approval;
}

async function withDeadline(action, signal) {
  signal.throwIfAborted();
  let abort;
  const stopped = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    const running = Promise.resolve().then(() => {
      signal.throwIfAborted();
      return action();
    });
    return await Promise.race([stopped, running]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

async function openLedger(storage, initialize, approvalDigest, checkWindow) {
  const directory = await storage.prepare();
  const path = join(directory, ledgerName);
  checkWindow();
  if (initialize) {
    const file = await open(path, "wx", 0o600);
    await file.close();
  }
  const file = await lstat(path);
  if (
    !file.isFile() ||
    file.nlink !== 1 ||
    relative(path, await realpath(path)) !== ""
  )
    throw new Error(
      "Approval B requires a regular ledger in restricted local storage.",
    );

  const db = new DatabaseSync(path);
  try {
    // Use rollback journaling. EXTRA synchronizes the journal directory at commit.
    const journalMode = db.prepare("PRAGMA journal_mode = DELETE").get();
    db.exec("PRAGMA synchronous = EXTRA");
    if (
      journalMode?.journal_mode !== "delete" ||
      db.prepare("PRAGMA synchronous").get()?.synchronous !== 3
    )
      throw new Error(
        "The Approval B ledger could not verify durable commits.",
      );
    if (initialize) {
      db.exec("BEGIN IMMEDIATE");
      db.exec(
        "CREATE TABLE approval (id INTEGER PRIMARY KEY CHECK (id = 1), digest TEXT NOT NULL, reserved_nano_usd INTEGER NOT NULL CHECK (reserved_nano_usd > 0)) STRICT",
      );
      db.exec(
        "CREATE TABLE reservations (caller INTEGER NOT NULL CHECK (caller IN (0, 1)), turn_digest TEXT NOT NULL, request_digest TEXT NOT NULL UNIQUE, proof_digest TEXT NOT NULL, input_tokens INTEGER NOT NULL CHECK (input_tokens BETWEEN 1 AND 4250), reserved_nano_usd INTEGER NOT NULL CHECK (reserved_nano_usd > 0), PRIMARY KEY (caller, turn_digest)) STRICT",
      );
      db.prepare(
        "INSERT INTO approval (id, digest, reserved_nano_usd) VALUES (1, ?, ?)",
      ).run(approvalDigest, windowReserve);
      db.exec("COMMIT");
    }
    requireLedgerApproval(db, approvalDigest);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function requireLedgerApproval(db, approvalDigest) {
  const recorded = db
    .prepare("SELECT digest, reserved_nano_usd FROM approval WHERE id = 1")
    .get();
  if (
    recorded?.digest !== approvalDigest ||
    recorded.reserved_nano_usd !== Number(windowReserve)
  )
    throw new Error(
      "The Approval B ledger belongs to a different approval or reserve.",
    );
}

function reserveRequest(
  db,
  approvalDigest,
  caller,
  turnId,
  proof,
  checkWindow,
) {
  db.exec("BEGIN IMMEDIATE");
  try {
    checkWindow();
    requireLedgerApproval(db, approvalDigest);
    const counts = db
      .prepare(
        "SELECT COUNT(*) AS total, COUNT(CASE WHEN caller = ? THEN 1 END) AS forCaller, COALESCE(SUM(reserved_nano_usd), 0) AS reserved FROM reservations",
      )
      .get(caller);
    if (
      counts.total >= totalRequests ||
      counts.forCaller >= requestsPerCaller ||
      BigInt(counts.reserved) + requestReserve > windowReserve
    )
      throw new Error("Approval B request limit reached.");
    db.prepare(
      "INSERT INTO reservations (caller, turn_digest, request_digest, proof_digest, input_tokens, reserved_nano_usd) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(
      caller,
      digest(turnId),
      proof.requestSha256,
      proof.evidenceSha256,
      proof.inputTokens,
      requestReserve,
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    if (
      error?.code === "ERR_SQLITE_ERROR" &&
      [1555, 2067].includes(error.errcode)
    )
      throw new Error("The request or turn was already reserved.");
    throw error;
  }
}

// The trusted offline caller supplies scope-checked context, reviewed approval,
// an evidence verifier that does not submit requests, and scripted transport.
// This module is outside the hosted voice entry points and has no provider client.
export async function openOfflineApprovalBGate({
  approval: rawApproval,
  sourceSha,
  verifyInput,
  submitScripted,
  storage = qualityRecordStorage(),
  initialize = false,
  now = Date.now,
}) {
  if (typeof verifyInput !== "function" || typeof submitScripted !== "function")
    throw new Error(
      "An offline count verifier and scripted transport are required.",
    );
  const approval = checkApproval(rawApproval, sourceSha, now);
  const approvedScopes = approval.scopes.map(scopeKey);
  const approvalDigest = digest(
    JSON.stringify(approval, (_key, value) =>
      typeof value === "bigint" ? formatUsdNano(value) : value,
    ),
  );
  const db = await openLedger(storage, initialize, approvalDigest, () =>
    approvalAt(approval, now()),
  );
  return {
    async submit({ scope: rawScope, context, signal: callerSignal }) {
      const deadline = performance.now() + deadlineMs;
      const timeout = AbortSignal.timeout(deadlineMs);
      const signal = callerSignal
        ? AbortSignal.any([callerSignal, timeout])
        : timeout;
      const checkWindow = () => {
        signal.throwIfAborted();
        if (performance.now() >= deadline)
          throw new Error("Approval B discovery deadline elapsed.");
        approvalAt(approval, now());
      };
      checkWindow();
      const requestScope = scope.parse(rawScope);
      const caller = approvedScopes.indexOf(scopeKey(requestScope));
      if (caller < 0)
        throw new Error("The turn is outside the approved caller scopes.");

      const turnId = identifier.parse(context?.data?.currentTurn?.id);
      const body = discoveryRequestBody(context, profileId);
      const request = JSON.parse(body);
      if (
        discoveryPromptVersion !== promptVersion ||
        request.model !== modelId ||
        request.service_tier !== "default" ||
        request.max_output_tokens !== outputTokenLimit ||
        request.stream !== undefined ||
        request.reasoning?.effort !== "none" ||
        request.text?.format?.strict !== true ||
        request.store !== false ||
        !Array.isArray(request.tools) ||
        request.tools.length !== 0
      )
        throw new Error(
          "The request does not match the approved discovery envelope.",
        );
      if (JSON.parse(request.input[0].content).currentTurn?.id !== turnId)
        throw new Error(
          "The serialized request does not match the approved turn.",
        );
      const requestSha256 = digest(body);
      const count = verifiedInputSchema.safeParse(
        await withDeadline(
          () =>
            verifyInput({
              body,
              requestSha256,
              scope: requestScope,
              turnId,
              sourceSha,
              billingScopeSha256: approval.finances.billingScopeSha256,
              signal,
            }),
          signal,
        ),
      );
      if (
        !count.success ||
        count.data.sourceSha !== sourceSha ||
        count.data.requestSha256 !== requestSha256 ||
        count.data.billingScopeSha256 !==
          approval.finances.billingScopeSha256 ||
        count.data.turnId !== turnId ||
        scopeKey(count.data.scope) !== approvedScopes[caller]
      )
        throw new Error(
          "Verified input count is missing, exceeds 4,250 tokens, or does not match the exact request.",
        );

      reserveRequest(
        db,
        approvalDigest,
        caller,
        turnId,
        count.data,
        checkWindow,
      );
      return withDeadline(() => {
        checkWindow();
        return submitScripted({ body, requestSha256, signal });
      }, signal);
    },
    close() {
      db.close();
    },
  };
}
