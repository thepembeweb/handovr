import { Pool, type PoolClient } from "pg";

export function openVoicePool(connectionString: string) {
  const pool = new Pool({
    connectionString,
    max: 4,
    connectionTimeoutMillis: 2500,
    idleTimeoutMillis: 5000,
    statement_timeout: 3000,
    lock_timeout: 1500,
    application_name: "handovr-m1",
    allowExitOnIdle: true,
  });
  pool.on("error", () => {
    console.warn(JSON.stringify({ event: "voice_database_idle_error" }));
  });
  return pool;
}

export async function transaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    throw error;
  } finally {
    client.release(broken);
  }
}
