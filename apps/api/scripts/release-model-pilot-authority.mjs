import { z } from "zod";

const repository = "thepembeweb/handovr";
const api = "https://api.github.com/repos/" + repository;
const pilotRefs = {
  discovery: "refs/tags/handovr-release-pilot-v1-discovery",
  artifact: "refs/tags/handovr-release-pilot-v1-artifact",
};

const revisionTimestamp =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u;

export const pilotRulesetUpdatedAt = z
  .string()
  .datetime({ offset: true })
  .regex(revisionTimestamp)
  .transform((timestamp) => {
    const [, second, fraction = "", offset] = revisionTimestamp.exec(timestamp);
    // Date can convert the UTC second. Keep all fractional digits outside
    // Date so different revisions in the same millisecond stay distinct.
    const utcSecond = new Date(second + offset).toISOString().slice(0, -5);
    const digits = fraction.replace(/0+$/u, "");
    return utcSecond + (digits ? "." + digits : "") + "Z";
  });

const rulesetSchema = z.object({
  id: z.number().int().positive().safe(),
  source: z.literal(repository),
  source_type: z.literal("Repository"),
  target: z.literal("tag"),
  enforcement: z.literal("active"),
  updated_at: pilotRulesetUpdatedAt,
  bypass_actors: z.array(z.unknown()).length(0).optional(),
  conditions: z.object({
    ref_name: z.object({
      include: z.array(z.string()),
      exclude: z.array(z.string()).length(0),
    }),
  }),
  rules: z.array(z.object({ type: z.string() })),
});

const refSchema = z.object({
  ref: z.string(),
  object: z.object({ sha: z.string(), type: z.literal("commit") }),
});

export function releasePilotAuthority(options) {
  return githubAttemptAuthority(options, pilotRefs);
}

export const qualificationRefs = Object.freeze({
  m1: "refs/tags/handovr-la02-m1-discovery-v1",
  m2: "refs/tags/handovr-la02-m2-artifact-v1",
});

export function releaseQualificationAuthority(options) {
  return githubAttemptAuthority(options, qualificationRefs, true);
}

function githubAttemptAuthority({ token, send }, refs, exact = false) {
  if (!token?.trim() || typeof send !== "function")
    throw new Error(
      "Pilot requires the shared repository authority credential.",
    );

  async function request(path, { method, signal, body }) {
    signal.throwIfAborted();
    return send(api + path, {
      method,
      signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
      redirect: "error",
      cache: "no-store",
      headers: {
        accept: "application/vnd.github+json",
        authorization: "Bearer " + token,
        "content-type": "application/json",
        "x-github-api-version": "2022-11-28",
      },
      ...(body && { body: JSON.stringify(body) }),
    });
  }

  async function verifyProtection({ rulesetId, rulesetUpdatedAtUtc }, signal) {
    const reviewedRevision =
      pilotRulesetUpdatedAt.safeParse(rulesetUpdatedAtUtc);
    if (
      !Number.isSafeInteger(rulesetId) ||
      rulesetId <= 0 ||
      !reviewedRevision.success
    )
      throw new Error("Invalid reviewed pilot ruleset revision.");

    const response = await request("/rulesets/" + rulesetId, {
      method: "GET",
      signal,
    });
    if (response.status !== 200)
      throw new Error("Pilot tag protection is unavailable.");
    const parsed = rulesetSchema.safeParse(await response.json());
    if (
      !parsed.success ||
      parsed.data.id !== rulesetId ||
      parsed.data.updated_at !== reviewedRevision.data ||
      !Object.values(refs).every((name) =>
        parsed.data.conditions.ref_name.include.includes(name),
      ) ||
      (exact &&
        (parsed.data.bypass_actors === undefined ||
          parsed.data.conditions.ref_name.include.length !==
            Object.keys(refs).length ||
          parsed.data.rules.some((rule) => rule.type === "creation"))) ||
      !["update", "deletion"].every((type) =>
        parsed.data.rules.some((rule) => rule.type === type),
      )
    )
      throw new Error(
        "Pilot tag protection does not match the reviewed revision.",
      );
    signal.throwIfAborted();
  }

  async function verifySource(sourceSha, signal) {
    const [repositoryResponse, response] = await Promise.all([
      request("", { method: "GET", signal }),
      request("/git/ref/heads/main", { method: "GET", signal }),
    ]);
    if (repositoryResponse.status !== 200)
      throw new Error(
        "Qualification repository privacy could not be confirmed.",
      );
    const repo = await repositoryResponse.json();
    if (repo?.full_name !== repository || repo.private !== true)
      throw new Error("Qualification expected the private Handovr repository.");
    if (response.status !== 200)
      throw new Error(
        "Qualification source could not be read from GitHub main.",
      );
    const current = refSchema.safeParse(await response.json());
    if (
      !current.success ||
      current.data.ref !== "refs/heads/main" ||
      current.data.object.sha !== sourceSha
    )
      throw new Error("Qualification source differs from GitHub main.");
    signal.throwIfAborted();
  }

  return {
    verifyProtection,
    ...(exact && { verifySource }),
    async claim({ workload, sourceSha, protection, beforeCreate }, signal) {
      if (!Object.hasOwn(refs, workload) || !/^[a-f0-9]{40}$/u.test(sourceSha))
        throw new Error("Invalid shared pilot claim.");
      const ref = refs[workload];
      await verifyProtection(protection, signal);
      if (exact) {
        await verifySource(sourceSha, signal);
        if (typeof beforeCreate !== "function")
          throw new Error(
            "Qualification claim requires a final admission check.",
          );
        beforeCreate();
      }

      // GitHub creates a reference only if it is absent. A lookup followed
      // by an update would let concurrent hosts both enter the model route.
      const created = await request("/git/refs", {
        method: "POST",
        signal,
        body: { ref, sha: sourceSha },
      });
      if (created.status !== 201)
        throw new Error(
          "Pilot slot is consumed or its shared claim could not be confirmed.",
        );
      const record = refSchema.safeParse(await created.json());
      if (
        !record.success ||
        record.data.ref !== ref ||
        record.data.object.sha !== sourceSha
      )
        throw new Error(
          "Pilot shared claim did not confirm the approved slot and source.",
        );
      signal.throwIfAborted();
    },
  };
}
