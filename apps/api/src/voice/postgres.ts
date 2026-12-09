import {
  Pool,
  type PoolClient,
  type QueryResult,
  type QueryResultRow,
} from "pg";
import { remainingMs, type VoiceDeadline } from "./deadline.js";

export function openVoicePool(connectionString: string) {
  const pool = new Pool({
    connectionString,
    max: 4,
    connectionTimeoutMillis: 2500,
    idleTimeoutMillis: 5000,
    query_timeout: 6000,
    application_name: "handovr-m1",
    allowExitOnIdle: true,
  });
  pool.on("error", () => {
    console.warn(JSON.stringify({ event: "voice_database_idle_error" }));
  });
  return pool;
}

export type VoiceTransaction = {
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<Row>>;
};

export class VoiceDatabaseDeadline extends Error {
  constructor(readonly stage: "acquire" | "work") {
    super("Voice database deadline or cancellation in " + stage);
  }
}

export class VoiceCommitUnconfirmed extends Error {
  constructor() {
    super("Voice database commit could not be confirmed");
  }
}

export async function transaction<T>(
  pool: Pool,
  work: (client: VoiceTransaction) => Promise<T>,
  deadline?: VoiceDeadline,
): Promise<T> {
  let client: PoolClient | undefined;
  let connectionError: Error | undefined;
  const onConnectionError = (error: Error) => {
    connectionError ??= error;
  };
  let sentCommit = false;
  let abandoned = false;
  let timer: NodeJS.Timeout | undefined;

  const deadlineError = () =>
    new VoiceDatabaseDeadline(client ? "work" : "acquire");
  const check = () => {
    if (connectionError) throw connectionError;
    if (
      abandoned ||
      (deadline && (remainingMs(deadline) === 0 || deadline.signal?.aborted))
    ) {
      throw deadlineError();
    }
  };
  const release = (destroy: boolean) => {
    const leased = client;
    client = undefined;
    if (!leased) return;
    if (destroy || connectionError) {
      // PostgreSQL can terminate a checked-out connection between queries.
      // Keep its listener until shutdown so a second socket error is handled.
      leased.once("end", () => leased.off("error", onConnectionError));
      leased.release(true);
    } else {
      leased.off("error", onConnectionError);
      leased.release();
    }
  };
  let abort: (() => void) | undefined;

  const execute = async () => {
    check();
    const acquired = await pool.connect();
    try {
      check();
    } catch (error) {
      // The queued checkout completed after the caller's deadline. No SQL was submitted.
      acquired.release();
      throw error;
    }
    client = acquired;
    acquired.on("error", onConnectionError);
    const query: VoiceTransaction["query"] = (text, values) => {
      check();
      return acquired.query(text, values);
    };
    try {
      if (deadline) {
        await query("BEGIN");
        const remaining = Math.max(1, remainingMs(deadline));
        // PG17+ can also cap the entire transaction on the server. The driver
        // lease watchdog below still bounds acquisition, network I/O and older servers.
        await query(
          `
          SELECT set_config('statement_timeout', $1, true),
            set_config('lock_timeout', $2, true),
            set_config('idle_in_transaction_session_timeout', $3, true),
            CASE WHEN current_setting('server_version_num')::int >= 170000
              THEN set_config('transaction_timeout', $3, true) END
        `,
          [
            Math.min(remaining, 3000) + "ms",
            Math.min(remaining, 1500) + "ms",
            remaining + "ms",
          ],
        );
      } else {
        await query(
          "BEGIN; SET LOCAL statement_timeout = '3s'; SET LOCAL lock_timeout = '1500ms'; SET LOCAL idle_in_transaction_session_timeout = '5s'",
        );
      }
      const result = await work({ query });
      check();
      sentCommit = true;
      await acquired.query("COMMIT");
      return result;
    } catch (error) {
      if (sentCommit) {
        release(true);
        throw new VoiceCommitUnconfirmed();
      }
      if (
        abandoned ||
        connectionError ||
        error instanceof VoiceDatabaseDeadline ||
        (error instanceof Error && error.message === "Query read timeout")
      ) {
        release(true);
        throw error;
      }
      try {
        await query("ROLLBACK");
      } catch {
        release(true);
      }
      throw error;
    }
  };

  try {
    if (!deadline) return await execute();
    check();
    const interruption = new Promise<never>((_resolve, reject) => {
      abort = () => {
        const error = sentCommit
          ? new VoiceCommitUnconfirmed()
          : deadlineError();
        abandoned = true;
        // pg-pool removes this lease and closes its client. A promise rejection
        // alone would leave the server query running on a reusable connection.
        release(true);
        reject(error);
      };
      deadline.signal?.addEventListener("abort", abort, { once: true });
      timer = setTimeout(abort, remainingMs(deadline));
    });
    return await Promise.race([execute(), interruption]);
  } finally {
    clearTimeout(timer);
    if (abort) deadline?.signal?.removeEventListener("abort", abort);
    release(false);
  }
}
