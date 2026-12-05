/**
 * Build-time database check for hosts where the build log is the only window.
 *
 * Prints what the database URL is made of and tries one connection, so a
 * wrong or mis-pasted password shows up with a clear reason instead of
 * Prisma's generic P1000. It never prints the password itself.
 *
 * Also reports whether Redis and the login mail server (EMAIL_SERVER) accept
 * their passwords, and whether sign-in is limited by ALLOWED_EMAILS. Those are
 * warnings, never fatal.
 *
 * Usage: tsx scripts/db-check.ts   (exits 1 when the database connection fails)
 */
import Redis from "ioredis";
import nodemailer from "nodemailer";
import pg from "pg";
import { cleanPassword, databaseUrl, redisUrl, smtpUrl } from "../lib/connection-urls";

try {
  process.loadEnvFile(".env");
} catch {
  // No .env file: the host passes the variables directly.
}

function describeUrl(name: string, raw: string | undefined) {
  if (!raw) {
    console.log(`[db-check] ${name}: not set`);
    return;
  }
  try {
    const url = new URL(raw.trim());
    console.log(
      `[db-check] ${name}: user=${decodeURIComponent(url.username) || "(none)"} ` +
        `host=${url.hostname} port=${url.port || "(default)"} ` +
        `database=${url.pathname.replace(/^\//, "") || "(none)"} ` +
        `password-in-url=${url.password ? "yes" : "no"}`,
    );
  } catch {
    console.log(`[db-check] ${name}: is not a valid URL`);
  }
}

function describePassword(raw: string | undefined) {
  if (raw === undefined) {
    console.log("[db-check] DATABASE_PASSWORD: not set");
    return;
  }
  const cleaned = cleanPassword(raw);
  const notes: string[] = [];
  if (raw !== raw.trim()) notes.push("had spaces or a line break around it (removed)");
  if (raw.includes("://")) notes.push("looked like a whole URL (only its password is used)");
  if (/^\[.*\]$/.test(cleaned)) notes.push("still looks like a [PLACEHOLDER]");
  if (/\s/.test(cleaned)) notes.push("contains spaces");
  console.log(
    `[db-check] DATABASE_PASSWORD: set, ${cleaned.length} characters used` +
      (notes.length ? ` (${notes.join("; ")})` : ""),
  );
}

/** Reports whether Redis accepts the configured password. Never fatal. */
async function checkRedis() {
  describeUrl("REDIS_URL", process.env.REDIS_URL);
  const raw = process.env.REDIS_PASSWORD;
  console.log(
    raw === undefined
      ? "[db-check] REDIS_PASSWORD: not set"
      : `[db-check] REDIS_PASSWORD: set, ${cleanPassword(raw).length} characters used`,
  );
  const url = redisUrl();
  if (!url) return;
  const redis = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 10_000,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });
  // The auth error arrives as an "error" event; the rejected promise only
  // says the connection closed.
  let lastError: Error | undefined;
  redis.on("error", (error: Error) => {
    lastError = error;
  });
  try {
    await redis.connect();
    await redis.ping();
    console.log("[db-check] OK: connected to Redis");
  } catch (error) {
    const message =
      lastError?.message ?? (error instanceof Error ? error.message : String(error));
    console.warn(`[db-check] WARNING: Redis failed: ${message}`);
    if (/WRONGPASS|NOAUTH|password/i.test(message)) {
      console.warn(
        "[db-check] Redis rejected the password. Set the same password in Redis Cloud " +
          "(Default user) and in REDIS_PASSWORD.",
      );
    }
  } finally {
    redis.disconnect();
  }
}

/** Reports whether the SMTP server for login links accepts the login. */
async function checkMail() {
  const allowed = (process.env.ALLOWED_EMAILS ?? "").split(",").filter((e) => e.trim());
  console.log(
    allowed.length
      ? `[db-check] ALLOWED_EMAILS: ${allowed.length} address(es) may sign in`
      : "[db-check] WARNING: ALLOWED_EMAILS is empty, so anyone can sign up",
  );
  const url = smtpUrl();
  if (!url) {
    console.log("[db-check] EMAIL_SERVER: not set (Resend is used for login links)");
    return;
  }
  describeUrl("EMAIL_SERVER", process.env.EMAIL_SERVER);
  const raw = process.env.EMAIL_PASSWORD;
  if (raw !== undefined) {
    console.log(`[db-check] EMAIL_PASSWORD: set, ${cleanPassword(raw).length} characters used`);
  }
  try {
    await nodemailer.createTransport(url, { connectionTimeout: 10_000 }).verify();
    console.log("[db-check] OK: the mail server accepted the login");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[db-check] WARNING: mail server check failed: ${message}`);
  }
}

async function main() {
  await checkRedis();
  await checkMail();
  describeUrl("DATABASE_URL", process.env.DATABASE_URL);
  describePassword(process.env.DATABASE_PASSWORD);

  const connectionString = databaseUrl();
  if (!connectionString) {
    console.error("[db-check] FAILED: DATABASE_URL is not set");
    process.exit(1);
  }

  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 15_000 });
  try {
    await client.connect();
    await client.query("select 1");
    console.log("[db-check] OK: connected to the database");
  } catch (error) {
    const err = error as { code?: string; message?: string };
    console.error(
      `[db-check] FAILED: ${err.code ? `${err.code} ` : ""}${err.message ?? String(error)}`,
    );
    if (/password|authentication/i.test(err.message ?? "")) {
      console.error(
        "[db-check] The database rejected the password. Reset it in Supabase " +
          "(Project Settings > Database) and paste the new one into DATABASE_PASSWORD.",
      );
    }
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => undefined);
  }
}

void main();
