import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { studioUsernameSchema, type StudioSession } from "@handovr/contracts";
import { databaseBudget } from "../discovery/records.js";
import { transaction } from "../voice/postgres.js";

const lifetime = 8 * 60 * 60;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const dummySalt = randomBytes(16);
const dummyHash = randomBytes(64);
const hash = (value: string) => createHash("sha256").update(value).digest();
const accountLock =
  "SELECT pg_advisory_xact_lock(hashtext('studio-account:' || $1))";
const csrf = (token: string) =>
  createHmac("sha256", token)
    .update("handovr-studio-csrf-v1")
    .digest("base64url");

function passwordHash(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

export async function provisionManager(
  pool: Pool,
  rawUsername: string,
  password: string,
) {
  const username = studioUsernameSchema.parse(rawUsername);
  if (password.length < 15 || password.length > 128)
    throw new Error("Use a manager password of 15 to 128 characters");
  const salt = randomBytes(16);
  const verifier = await passwordHash(password, salt);
  return transaction(
    pool,
    async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(68471007)");
      const existing = await client.query<{ user_id: string }>(
        "SELECT user_id FROM handovr_m1.studio_credentials WHERE username = $1",
        [username],
      );
      const userId = existing.rows[0]?.user_id ?? "user:" + randomUUID();
      await client.query(accountLock, [userId]);
      await client.query(
        "INSERT INTO handovr_m1.users (id) VALUES ($1) ON CONFLICT DO NOTHING",
        [userId],
      );
      await client.query(
        `INSERT INTO handovr_m1.studio_credentials (user_id, username, salt, password_hash)
      VALUES ($1,$2,$3,$4) ON CONFLICT (user_id) DO UPDATE
      SET salt = excluded.salt, password_hash = excluded.password_hash`,
        [userId, username, salt, verifier],
      );
      await client.query(
        "DELETE FROM handovr_m1.studio_sessions WHERE user_id = $1",
        [userId],
      );
      return userId;
    },
    databaseBudget(),
  );
}

export class StudioAuth {
  private readonly cookieName: string;

  constructor(
    private readonly pool: Pool,
    private readonly origin: string,
    private readonly secure: boolean,
  ) {
    this.cookieName = secure ? "__Host-handovr-studio" : "handovr-studio";
  }

  checkOrigin(request: FastifyRequest) {
    return request.headers.origin === this.origin;
  }

  private token(request: FastifyRequest) {
    const matching = (request.headers.cookie ?? "")
      .split(";")
      .map((part) => part.trim())
      .filter((part) => part.startsWith(this.cookieName + "="));
    const token =
      matching.length === 1
        ? matching[0]?.slice(this.cookieName.length + 1)
        : undefined;
    return token && tokenPattern.test(token) ? token : undefined;
  }

  private cookie(reply: FastifyReply, value: string, age: number) {
    reply.header(
      "Set-Cookie",
      this.cookieName +
        "=" +
        value +
        "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
        age +
        (this.secure ? "; Secure" : ""),
    );
  }

  async session(request: FastifyRequest): Promise<StudioSession | undefined> {
    const token = this.token(request);
    if (!token) return;
    return transaction(
      this.pool,
      async (client) => {
        const { rows } = await client.query<{
          username: string;
          user_id: string;
          expires_at: Date;
        }>(
          `SELECT c.username, s.user_id, s.expires_at FROM handovr_m1.studio_sessions s
        JOIN handovr_m1.studio_credentials c ON c.user_id=s.user_id
        WHERE s.token_digest=$1 AND s.expires_at > clock_timestamp()`,
          [hash(token)],
        );
        const row = rows[0];
        return (
          row && {
            username: row.username,
            userId: row.user_id,
            expiresAt: row.expires_at.toISOString(),
            csrfToken: csrf(token),
          }
        );
      },
      databaseBudget(),
    );
  }

  checkCsrf(request: FastifyRequest, session: StudioSession) {
    const submitted = request.headers["x-csrf-token"];
    return (
      this.checkOrigin(request) &&
      typeof submitted === "string" &&
      tokenPattern.test(submitted) &&
      timingSafeEqual(Buffer.from(submitted), Buffer.from(session.csrfToken))
    );
  }

  async login(
    request: FastifyRequest,
    reply: FastifyReply,
    username: string,
    password: string,
  ) {
    // Bound expensive password verification across invocations and per identity.
    const credential = await transaction(
      this.pool,
      async (client) => {
        await client.query(
          "DELETE FROM handovr_m1.studio_login_limits WHERE window_start < clock_timestamp() - interval '30 minutes'",
        );
        for (const [bucket, seconds, limit] of [
          ["global", 60, 60],
          ["account:" + hash(username).toString("hex"), 900, 8],
        ] as const) {
          const result = await client.query(
            `INSERT INTO handovr_m1.studio_login_limits AS current (bucket, window_start, attempts)
          VALUES ($1,to_timestamp(floor(extract(epoch from clock_timestamp()) / $2::integer) * $2::integer),1)
          ON CONFLICT (bucket, window_start) DO UPDATE SET attempts=current.attempts+1
          WHERE current.attempts < $3 RETURNING attempts`,
            [bucket, seconds, limit],
          );
          if (!result.rowCount) return "limited" as const;
        }
        const { rows } = await client.query<{
          user_id: string;
          salt: Buffer;
          password_hash: Buffer;
        }>(
          "SELECT user_id, salt, password_hash FROM handovr_m1.studio_credentials WHERE username=$1",
          [username],
        );
        return rows[0];
      },
      databaseBudget(),
    );
    if (credential === "limited") return "limited" as const;
    const candidate = await passwordHash(
      password,
      credential?.salt ?? dummySalt,
    );
    if (
      !timingSafeEqual(candidate, credential?.password_hash ?? dummyHash) ||
      !credential
    )
      return "invalid" as const;

    const token = randomBytes(32).toString("base64url");
    const prior = this.token(request);
    const result = await transaction(
      this.pool,
      async (client) => {
        // Password resets invalidate sessions and fence concurrent login completion.
        await client.query(accountLock, [credential.user_id]);
        const identity = await client.query(
          "SELECT 1 FROM handovr_m1.studio_credentials WHERE user_id=$1 AND password_hash=$2",
          [credential.user_id, credential.password_hash],
        );
        if (!identity.rowCount) return;
        await client.query(
          "DELETE FROM handovr_m1.studio_sessions WHERE expires_at<=clock_timestamp() OR token_digest=$1",
          [prior ? hash(prior) : null],
        );
        const { rows } = await client.query<{ expires_at: Date }>(
          `INSERT INTO handovr_m1.studio_sessions (token_digest,user_id,expires_at)
        VALUES ($1,$2,clock_timestamp() + $3 * interval '1 second') RETURNING expires_at`,
          [hash(token), credential.user_id, lifetime],
        );
        return rows[0]?.expires_at;
      },
      databaseBudget(),
    );
    if (!result) return "invalid" as const;
    this.cookie(reply, token, lifetime);
    return {
      username,
      userId: credential.user_id,
      expiresAt: result.toISOString(),
      csrfToken: csrf(token),
    };
  }

  async logout(request: FastifyRequest, reply: FastifyReply) {
    const token = this.token(request);
    if (token) {
      await transaction(
        this.pool,
        (client) =>
          client.query(
            "DELETE FROM handovr_m1.studio_sessions WHERE token_digest=$1",
            [hash(token)],
          ),
        databaseBudget(),
      );
    }
    this.cookie(reply, "", 0);
  }
}
