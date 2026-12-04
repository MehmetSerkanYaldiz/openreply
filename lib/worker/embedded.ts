import { NextRequest } from "next/server";
import { startWorkerRuntime } from "@/lib/worker/runtime";
import { GET as refreshTokens } from "@/app/api/cron/refresh-tokens/route";
import { GET as snapshotFollowers } from "@/app/api/cron/snapshot-followers/route";

/**
 * The worker, run inside the web server.
 *
 * Some hosts give an app exactly one long-running process and no background
 * workers or scheduler (Hostinger's web and cloud plans, for one). With
 * EMBEDDED_WORKER=true, instrumentation.ts starts this when the server starts:
 * the queue worker and comment polling from lib/worker/runtime.ts, plus the
 * daily jobs that scripts/cron.sh would otherwise call (attach-next-reel
 * already runs in the polling sweep).
 */
const DAILY_CHECK_INTERVAL_MS = 15 * 60_000;
// The same hour scripts/cron.sh uses. Token refresh has a 10-day window before
// expiry, so only "once a day" matters, not the exact time.
const DAILY_HOUR_UTC = 5;

type CronHandler = (request: NextRequest) => Promise<Response>;

async function runCron(name: string, handler: CronHandler) {
  const secret = process.env.CRON_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) {
    console.error(`[Embedded worker] ${name} skipped: no CRON_SECRET or NEXTAUTH_SECRET`);
    return;
  }
  try {
    const response = await handler(
      new NextRequest(`http://embedded.local/api/cron/${name}`, {
        headers: { authorization: `Bearer ${secret}` },
      })
    );
    console.log(`[Embedded worker] ${name}: ${response.status}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error(`[Embedded worker] ${name} failed:`, message);
  }
}

const started = globalThis as unknown as { __openreplyEmbeddedWorker?: boolean };

export function startEmbeddedWorker(): void {
  // register() runs once per server, but a dev server's reloads can call it
  // again in the same process; one worker is enough.
  if (started.__openreplyEmbeddedWorker) return;
  started.__openreplyEmbeddedWorker = true;

  startWorkerRuntime("[Embedded worker]");

  let lastDailyRun = "";
  const daily = () => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    // Catches up after a restart too: any check at or after the hour on a day
    // that has not had its run yet runs the jobs.
    if (now.getUTCHours() < DAILY_HOUR_UTC || lastDailyRun === today) return;
    lastDailyRun = today;
    void (async () => {
      await runCron("refresh-tokens", refreshTokens);
      await runCron("snapshot-followers", snapshotFollowers);
    })();
  };
  setTimeout(daily, 60_000);
  setInterval(daily, DAILY_CHECK_INTERVAL_MS);
}
