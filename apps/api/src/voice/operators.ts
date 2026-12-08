import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { Pool } from "pg";
import { z } from "zod";
import { loadEnvironment } from "../config.js";
import { enqueueDemoJob } from "./jobs.js";
import { openVoicePool, transaction } from "./postgres.js";
import { secret, ttl } from "./settings.js";
import { VoiceStore } from "./store.js";

export async function migrateVoice(pool: Pool) {
  const [initial, lifecycle] = await Promise.all(
    ["001_voice.sql", "002_voice_lifecycle.sql"].map((name) =>
      readFile(new URL("../../migrations/" + name, import.meta.url), "utf8"),
    ),
  );
  if (initial === undefined || lifecycle === undefined)
    throw new Error("Voice migration files are missing");
  await transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(68471001)");
    const {
      rows: [existing],
    } = await client.query<{ present: boolean }>(
      "SELECT to_regclass('handovr_m1.migrations') IS NOT NULL AS present",
    );
    if (!existing?.present) await client.query(initial);
    const { rowCount } = await client.query(
      "SELECT version FROM handovr_m1.migrations WHERE version = 2",
    );
    if (rowCount === 0) {
      await client.query(lifecycle);
      await client.query(
        "INSERT INTO handovr_m1.migrations (version) VALUES (2)",
      );
    }
  });
}

async function run() {
  const operation = z
    .enum(["migrate", "invite", "enqueue"])
    .parse(process.argv[2]);
  const env = loadEnvironment({ ...process.env, VOICE_ENABLED: "false" });
  const url = z
    .string()
    .url()
    .refine((value) => /^postgres(ql)?:\/\//.test(value))
    .parse(
      operation === "migrate"
        ? process.env.DATABASE_URL_UNPOOLED
        : env.DATABASE_URL,
    );
  const pool = openVoicePool(url);
  try {
    if (operation === "migrate") {
      await migrateVoice(pool);
      process.stdout.write("M1 migration applied or already current\n");
    } else if (operation === "enqueue") {
      process.stdout.write("Job ID " + (await enqueueDemoJob(pool)) + "\n");
    } else {
      if (!process.stdout.isTTY)
        throw new Error("An interactive operator terminal is required");
      const store = new VoiceStore(
        pool,
        secret.parse(process.env.INVITATION_VERIFIER_SECRET),
        5,
      );
      const invite = await store.createSyntheticInterview(
        ttl.parse(process.env.INVITATION_TTL_SECONDS),
        env.INTERVIEW_DEFAULT_DURATION_SECONDS,
        env.INTERVIEW_MAX_DURATION_SECONDS,
      );
      process.stdout.write(
        "Interview " +
          invite.interviewId +
          "\nExpires at " +
          invite.expiresAt +
          "\nOne-time code for the test caller " +
          invite.code +
          "\n",
      );
    }
  } finally {
    await pool.end();
  }
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  void run().catch(() => {
    process.stderr.write(
      "M1 operator command failed. Check the command, TTY and database configuration.\n",
    );
    process.exitCode = 1;
  });
}
