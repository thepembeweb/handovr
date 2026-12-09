import { openVoicePool } from "../voice/postgres.js";
import { provisionManager } from "./auth.js";

async function run() {
  const {
    STUDIO_ADMIN_USERNAME,
    STUDIO_ADMIN_PASSWORD,
    DATABASE_URL_UNPOOLED,
  } = process.env;
  if (
    !STUDIO_ADMIN_USERNAME ||
    !STUDIO_ADMIN_PASSWORD ||
    !DATABASE_URL_UNPOOLED
  )
    throw new Error("Missing provisioning input");
  const pool = openVoicePool(DATABASE_URL_UNPOOLED);
  try {
    await provisionManager(pool, STUDIO_ADMIN_USERNAME, STUDIO_ADMIN_PASSWORD);
    process.stdout.write(
      "Knowledge Manager provisioned. Previous sessions revoked.\n",
    );
  } finally {
    await pool.end();
  }
}

void run().catch(() => {
  process.stderr.write(
    "Studio provisioning failed. Check the operator database and provisioning environment.\n",
  );
  process.exitCode = 1;
});
