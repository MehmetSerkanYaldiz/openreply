/**
 * Build-time database check for hosts where the build log is the only window.
 *
 * Prints what the database URL is made of and tries one connection, so a
 * wrong or mis-pasted password shows up with a clear reason instead of
 * Prisma's generic P1000. It never prints the password itself.
 *
 * Usage: tsx scripts/db-check.ts   (exits 1 when the connection fails)
 */
import pg from "pg";
import { cleanPassword, databaseUrl } from "../lib/connection-urls";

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

async function main() {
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
