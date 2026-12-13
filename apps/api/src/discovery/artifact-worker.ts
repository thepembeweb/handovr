import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { ArtifactSynthesis } from "@handovr/contracts";
import type { Pool } from "pg";
import { remainingMs, type VoiceDeadline } from "../voice/deadline.js";
import { VoiceDatabaseDeadline } from "../voice/postgres.js";
import {
  PostgresGenerationJobs,
  nextGenerationJob,
} from "./generation-jobs.js";
import {
  artifactLimits,
  artifactPromptVersion,
  buildArtifactContext,
  type ArtifactContext,
  type ArtifactGenerationModel,
  type ArtifactModelResult,
} from "./artifact-context.js";
import {
  issueArtifactBatch,
  issuedArtifactBatch,
} from "./artifact-batch-authority.js";
import { emptyArtifactSynthesis } from "./artifact-preparation.js";
import {
  artifactTelemetryMs,
  generationDeadline,
  generationDbBudget,
  hasGenerationTime,
  minimumProviderWindowMs,
  minimumPublicationWindowMs,
} from "./generation-budget.js";
import {
  generationTraceSchema,
  type GenerationTrace,
} from "./generation-trace.js";
import {
  artifactModelProfileIdSchema,
  openAiModelIdSchema,
} from "@handovr/contracts";
import type { Scope } from "./records.js";

const FAILURE: ArtifactModelResult = {
  ok: false,
  code: "provider_unavailable",
  responseConfirmed: false,
};

async function boundedModel(
  jobs: PostgresGenerationJobs,
  jobId: string,
  token: string,
  model: ArtifactGenerationModel,
  context: ArtifactContext,
  window: VoiceDeadline,
) {
  const cancellation = new AbortController();
  const watcher = new AbortController();
  const timeout = new AbortController();
  const signal = AbortSignal.any([
    cancellation.signal,
    timeout.signal,
    ...(window.signal ? [window.signal] : []),
  ]);
  const monitorSignal = AbortSignal.any([watcher.signal, signal]);
  const timer = setTimeout(() => timeout.abort(), remainingMs(window));
  let entered = false;
  const cancelled = (): Extract<ArtifactModelResult, { ok: false }> => ({
    ok: false,
    code:
      timeout.signal.aborted || remainingMs(window) === 0
        ? "timeout"
        : "cancelled",
    responseConfirmed: false,
  });

  const monitor = (async () => {
    while (!monitorSignal.aborted) {
      await delay(1000, undefined, { signal: monitorSignal });
      const authority = await jobs.checkAuthority(jobId, token, {
        at: window.at,
        signal: monitorSignal,
      });
      if (!authority.ok && !monitorSignal.aborted) cancellation.abort();
    }
  })().catch(() => {
    if (!monitorSignal.aborted) cancellation.abort();
  });

  let onAbort: (() => void) | undefined;
  let result: ArtifactModelResult;
  try {
    const interruption = new Promise<ArtifactModelResult>((resolve) => {
      onAbort = () => resolve(cancelled());
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    });
    result = await Promise.race([
      interruption,
      Promise.resolve()
        .then(() => {
          if (
            signal.aborted ||
            !hasGenerationTime(window, minimumProviderWindowMs)
          )
            return cancelled();
          entered = true;
          return model.generate(context, signal, window.at);
        })
        .catch(() => FAILURE),
    ]);
  } finally {
    watcher.abort();
    clearTimeout(timer);
    if (onAbort) signal.removeEventListener("abort", onAbort);
    await monitor;
  }
  if (result.ok && (signal.aborted || remainingMs(window) === 0))
    return {
      result: {
        ...cancelled(),
        usage: result.usage,
        accounting: result.accounting,
        responseConfirmed: true,
      },
      entered,
    };
  return { result, entered };
}

export type ArtifactWorkerBudget = {
  inputBytes?: number | undefined;
  deadlineMs?: number | undefined;
  providerMs?: number | undefined;
  platformAt?: number | undefined;
  signal?: AbortSignal | undefined;
};

export async function generateOneArtifactJob(
  pool: Pool,
  model: ArtifactGenerationModel,
  candidate?: Scope & { id: string },
  budget: ArtifactWorkerBudget = {},
) {
  const deadline = generationDeadline(
    budget.deadlineMs,
    budget.platformAt,
    budget.signal,
  );
  const exhausted = { status: "budget_exhausted" } as const;
  if (!hasGenerationTime(deadline, 1)) return exhausted;
  const selectionDeadline = generationDbBudget(deadline);
  let next: (Scope & { id: string }) | undefined;
  try {
    next = candidate ?? (await nextGenerationJob(pool, selectionDeadline));
  } catch (error) {
    // The watchdog uses whole milliseconds and can fire before a clock
    // recheck observes zero. Use the deadline that actually capped selection.
    if (
      error instanceof VoiceDatabaseDeadline &&
      (selectionDeadline.at === deadline.at || !hasGenerationTime(deadline, 1))
    )
      return exhausted;
    return { status: "unavailable" } as const;
  }
  if (!next) return { status: "idle" } as const;
  if (!hasGenerationTime(deadline, 1)) return exhausted;

  const jobs = new PostgresGenerationJobs(pool, next);
  const { id } = next;
  const token = randomUUID();
  const now = () => new Date().toISOString();
  const claimStarted = performance.now();
  const claim = await jobs.claim(
    {
      jobId: id,
      type: "generate_artifacts",
      leaseOwner: "artifact-dispatch",
      leaseToken: token,
      now: now(),
      leaseExpiresAt: new Date(
        Date.now() + artifactLimits.leaseMs,
      ).toISOString(),
    },
    deadline,
  );
  if (!claim.ok) {
    if (claim.code === "budget_exhausted") return exhausted;
    return {
      status:
        claim.code === "persistence_failure" ||
        claim.code === "commit_unconfirmed"
          ? "unavailable"
          : "idle",
    } as const;
  }
  // Anchor PostgreSQL's sampled duration before sending the query so time
  // spent acquiring locks or awaiting acknowledgement cannot extend authority.
  const execution = {
    ...deadline,
    at: Math.min(deadline.at, claimStarted + claim.value.leaseRemainingMs),
  };
  const completion = {
    jobId: id,
    leaseToken: token,
    now: now(),
    idempotencyKey: "artifact-completion:" + token,
  };
  let observations: GenerationTrace = {};
  const record = async (trace: GenerationTrace = {}) => {
    if (hasGenerationTime(execution, artifactTelemetryMs))
      await jobs.recordAttempt(
        id,
        token,
        { ...observations, ...trace },
        generationDbBudget(execution, artifactTelemetryMs),
      );
  };
  const fail = async (code: string, retry = false) => {
    if (!hasGenerationTime(execution, 100)) return exhausted;
    const result = await jobs.fail(
      completion,
      retry ? "retryable" : "permanent",
      execution,
    );
    const trace = generationTraceSchema.safeParse({ outcome: code });
    await record(trace.success ? trace.data : { outcome: "invalid_source" });
    return {
      status: result.ok
        ? result.value.status === "pending"
          ? "retry_scheduled"
          : "failed"
        : result.code === "lease_lost"
          ? "authority_lost"
          : result.code === "budget_exhausted"
            ? "budget_exhausted"
            : "unavailable",
    } as const;
  };

  const loaded = await jobs.loadInput(id, token, execution);
  if (!loaded.ok)
    return fail(loaded.code, loaded.code === "persistence_failure");
  if (!hasGenerationTime(execution, minimumPublicationWindowMs))
    return exhausted;
  const source = loaded.value;
  const context = buildArtifactContext(source, {
    ...artifactLimits,
    inputBytes: budget.inputBytes ?? artifactLimits.inputBytes,
  });
  if (!context.ok) return fail(context.code);
  observations = {
    contextBytes: context.value.bytes,
    promptVersion: artifactPromptVersion,
    model: openAiModelIdSchema.safeParse(model.modelId).data ?? "scripted",
    modelProfileId: artifactModelProfileIdSchema.safeParse(model.modelProfileId)
      .data,
  };
  let proposal: ArtifactSynthesis;
  if (!source.claims.length) {
    observations = { ...observations, actualInvocations: 0 };
    proposal = emptyArtifactSynthesis();
  } else {
    const synthesisEndsAt = execution.at - artifactLimits.completionReserveMs;
    const admission = {
      ...execution,
      at: synthesisEndsAt - minimumProviderWindowMs,
    };
    if (!hasGenerationTime(admission, 100)) {
      observations = { ...observations, actualInvocations: 0 };
      return fail("budget_exhausted");
    }
    const reservationStarted = performance.now();
    const begun = await jobs.beginInvocation(
      id,
      token,
      observations,
      admission,
    );
    if (!begun.ok) {
      observations = { ...observations, actualInvocations: 0 };
      return fail(begun.code);
    }
    execution.at = Math.min(
      execution.at,
      reservationStarted + begun.value.leaseRemainingMs,
    );
    const start = performance.now();
    const providerWindow = {
      ...execution,
      at: Math.min(
        execution.at - artifactLimits.completionReserveMs,
        start +
          Math.min(
            budget.providerMs ?? artifactLimits.providerMs,
            artifactLimits.providerMs,
          ),
      ),
    };
    if (!hasGenerationTime(providerWindow, minimumProviderWindowMs)) {
      observations = { ...observations, actualInvocations: 0 };
      return fail("budget_exhausted");
    }
    const { result, entered } = await boundedModel(
      jobs,
      id,
      token,
      model,
      context.value,
      providerWindow,
    );
    const counts = generationTraceSchema.safeParse({
      ...result.usage,
      ...result.accounting,
    });
    observations = {
      ...observations,
      ...(counts.success ? counts.data : {}),
      modelMs: Math.min(
        Math.ceil(performance.now() - start),
        artifactLimits.deadlineMs,
      ),
      actualInvocations: entered ? 1 : 0,
      providerResponse:
        result.ok || result.responseConfirmed ? "confirmed" : "unconfirmed",
      usage: result.usage && counts.success ? "known" : "unknown",
    };
    if (!result.ok)
      return fail(
        result.code,
        result.code === "rate_limit" && result.responseConfirmed,
      );
    proposal = result.proposal;
  }

  if (!hasGenerationTime(execution, minimumPublicationWindowMs))
    return exhausted;
  const batch = issueArtifactBatch(
    source,
    proposal,
    now(),
    source.claims.length ? observations.model : undefined,
  );
  if (!batch.ok) {
    observations = { ...observations, validation: "failed" };
    return fail(batch.code);
  }
  const receipt = issuedArtifactBatch(batch.value)!;
  observations = {
    ...observations,
    validation: "passed",
    artifacts: receipt.artifactCount,
    dependencies: receipt.dependencyCount,
  };
  if (!hasGenerationTime(execution, minimumPublicationWindowMs))
    return exhausted;
  const result = await jobs.complete(completion, batch.value, execution);
  if (result.ok) {
    await record();
    return { status: "succeeded" } as const;
  }
  if (result.code !== "commit_unconfirmed") {
    observations = { ...observations, publication: "rejected" };
    return fail(result.code);
  }

  if (hasGenerationTime(execution, minimumPublicationWindowMs)) {
    const reconciled = await jobs.reconcileCompletion(
      completion,
      batch.value,
      execution,
    );
    if (reconciled.ok && reconciled.value === "committed") {
      await record({ reconciliation: "confirmed" });
      return { status: "succeeded" } as const;
    }
    if (
      reconciled.ok &&
      reconciled.value === "can_replay" &&
      hasGenerationTime(execution, minimumPublicationWindowMs)
    ) {
      const replay = await jobs.complete(completion, batch.value, execution);
      if (replay.ok) {
        await record({ reconciliation: "replayed" });
        return { status: "succeeded" } as const;
      }
    }
  }
  await record({
    publication: "uncertain",
    reconciliation: "unresolved",
    outcome: "commit_unconfirmed",
  });
  return { status: "publication_uncertain" } as const;
}
