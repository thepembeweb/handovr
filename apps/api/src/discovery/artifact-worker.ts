import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { ArtifactSynthesis } from "@handovr/contracts";
import type { Pool } from "pg";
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
  emptyArtifactSynthesis,
  prepareArtifactBatch,
} from "./artifact-preparation.js";
import {
  generationTraceSchema,
  type GenerationTrace,
} from "./generation-trace.js";
import { supportedDiscoveryModel } from "./model-adapter.js";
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
  windowMs: number,
) {
  const cancellation = new AbortController();
  const watcher = new AbortController();
  const timeout = AbortSignal.timeout(windowMs);
  const signal = AbortSignal.any([cancellation.signal, timeout]);
  const monitor = async () => {
    while (!watcher.signal.aborted) {
      await delay(1000, undefined, { signal: watcher.signal });
      const authority = await jobs.checkAuthority(jobId, token);
      if (!authority.ok && !watcher.signal.aborted) {
        cancellation.abort();
        return;
      }
    }
  };
  void monitor().catch(() => {
    if (!watcher.signal.aborted) cancellation.abort();
  });
  let abort: (() => void) | undefined;
  try {
    const cancelled = new Promise<ArtifactModelResult>((resolve) => {
      abort = () =>
        resolve({
          ok: false,
          code: timeout.aborted ? "timeout" : "cancelled",
          responseConfirmed: false,
        });
      signal.addEventListener("abort", abort, { once: true });
    });
    return await Promise.race([
      cancelled,
      Promise.resolve()
        .then(() => model.generate(context, signal))
        .catch(() => FAILURE),
    ]);
  } finally {
    watcher.abort();
    if (abort) signal.removeEventListener("abort", abort);
  }
}

export type ArtifactWorkerBudget = {
  inputBytes?: number | undefined;
  deadlineMs?: number | undefined;
};

export async function generateOneArtifactJob(
  pool: Pool,
  model: ArtifactGenerationModel,
  candidate?: Scope & { id: string },
  budget: ArtifactWorkerBudget = {},
) {
  const deadline =
    performance.now() + (budget.deadlineMs ?? artifactLimits.deadlineMs);
  const next = candidate ?? (await nextGenerationJob(pool));
  if (!next) return { status: "idle" } as const;
  const jobs = new PostgresGenerationJobs(pool, next);
  const { id } = next;
  const token = randomUUID();
  const now = () => new Date().toISOString();
  const claimed = await jobs.claim(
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
    true,
  );
  if (!claimed.ok)
    return {
      status:
        claimed.code === "persistence_failure" ||
        claimed.code === "commit_unconfirmed"
          ? "unavailable"
          : "idle",
    } as const;
  const completion = {
    jobId: id,
    leaseToken: token,
    now: now(),
    idempotencyKey: "artifact-completion:" + token,
  };
  const record = async (trace: GenerationTrace) =>
    jobs.recordAttempt(id, token, trace);
  const fail = async (code: string, retry = false) => {
    const trace = generationTraceSchema.safeParse({ outcome: code });
    await record(trace.success ? trace.data : { outcome: "invalid_source" });
    const result = await jobs.fail(
      completion,
      retry ? "retryable" : "permanent",
    );
    return {
      status: result.ok
        ? result.value.status === "pending"
          ? "retry_scheduled"
          : "failed"
        : result.code === "lease_lost"
          ? "authority_lost"
          : "unavailable",
    } as const;
  };

  const loaded = await jobs.loadInput(id, token);
  if (!loaded.ok)
    return fail(loaded.code, loaded.code === "persistence_failure");
  const source = loaded.value;
  const context = buildArtifactContext(source, {
    ...artifactLimits,
    inputBytes: budget.inputBytes ?? artifactLimits.inputBytes,
  });
  if (!context.ok) return fail(context.code);
  const trace = {
    contextBytes: context.value.bytes,
    promptVersion: artifactPromptVersion,
    model:
      model.modelId === supportedDiscoveryModel
        ? supportedDiscoveryModel
        : "scripted",
  } as const;
  let proposal: ArtifactSynthesis;
  if (source.claims.length === 0) {
    await record({ ...trace, actualInvocations: 0 });
    proposal = emptyArtifactSynthesis();
  } else {
    if (
      deadline - performance.now() <
      artifactLimits.completionReserveMs + 1000
    )
      return fail("budget_exhausted");
    const begun = await jobs.beginInvocation(id, token, trace);
    if (!begun.ok) return fail(begun.code);
    const start = performance.now();
    const window = Math.floor(
      Math.min(
        artifactLimits.providerMs,
        deadline - start - artifactLimits.completionReserveMs,
      ),
    );
    if (window <= 0) return fail("budget_exhausted");
    const proposed = await boundedModel(
      jobs,
      id,
      token,
      model,
      context.value,
      window,
    );
    const accounting = generationTraceSchema.safeParse(proposed.usage ?? {});
    await record({
      ...(accounting.success ? accounting.data : {}),
      modelMs: Math.min(
        Math.ceil(performance.now() - start),
        artifactLimits.deadlineMs,
      ),
      actualInvocations: 1,
      providerResponse:
        proposed.ok || proposed.responseConfirmed ? "confirmed" : "unconfirmed",
      usage: proposed.usage && accounting.success ? "known" : "unknown",
    });
    if (!proposed.ok)
      return fail(
        proposed.code,
        proposed.code === "rate_limit" && proposed.responseConfirmed,
      );
    proposal = proposed.proposal;
  }
  if (performance.now() >= deadline - artifactLimits.completionReserveMs)
    return fail("budget_exhausted");
  const batch = prepareArtifactBatch(
    source,
    proposal,
    now(),
    source.claims.length ? trace.model : undefined,
  );
  if (!batch.ok) {
    await record({ validation: "failed" });
    return fail(batch.code);
  }
  await record({
    validation: "passed",
    artifacts: batch.value.length,
    dependencies: batch.value.reduce(
      (count, artifact) => count + artifact.claimDependencies.length,
      0,
    ),
  });
  const result = await jobs.complete(completion, batch.value);
  if (result.ok) return { status: "succeeded" } as const;
  if (result.code !== "commit_unconfirmed") {
    await record({ publication: "rejected" });
    return fail(result.code);
  }
  const reconciled = await jobs.reconcileCompletion(completion, batch.value);
  if (reconciled.ok) {
    if (reconciled.value === "committed") {
      await record({ reconciliation: "confirmed" });
      return { status: "succeeded" } as const;
    }
    if (performance.now() < deadline - 5000) {
      const replay = await jobs.complete(completion, batch.value);
      if (replay.ok) {
        await record({ reconciliation: "replayed" });
        return { status: "succeeded" } as const;
      }
    }
  }
  // Preserve the original attempt and digest authority. Expired entered attempts never rerun the model.
  await record({
    publication: "uncertain",
    reconciliation: "unresolved",
    outcome: "commit_unconfirmed",
  });
  return { status: "publication_uncertain" } as const;
}
