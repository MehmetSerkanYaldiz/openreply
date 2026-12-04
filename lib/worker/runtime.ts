import os from "node:os";
import { createDMWorker } from "@/lib/queue/dm-worker";
import { recordWorkerHeartbeat } from "@/lib/ops/worker-health";
import { reconcileComments } from "@/lib/polling/comment-reconciler";
import { attachPendingNextReels } from "@/lib/automation/attach-next-reel";

/**
 * Everything the DM worker process runs: the queue worker, its heartbeat, and
 * the comment polling sweep. `worker/dm-worker.ts` runs it as its own process;
 * `lib/worker/embedded.ts` runs it inside the web server on hosts that allow
 * only one process per app (see docs/deploy-hostinger.md).
 */
const HEARTBEAT_INTERVAL_MS = 30_000;
// Polling safety net for comments that webhooks miss. Runs with the worker
// because it must fire every few minutes and Vercel's free crons only run once
// a day.
const POLL_INTERVAL_MS = Number(
  process.env.COMMENT_POLL_INTERVAL_MS ?? 5 * 60_000
);

export interface WorkerRuntime {
  stop(): Promise<void>;
}

export function startWorkerRuntime(label = "[DM Worker]"): WorkerRuntime {
  const worker = createDMWorker();
  const startedAt = new Date().toISOString();

  console.log(`${label} Started`);

  async function heartbeat() {
    try {
      await recordWorkerHeartbeat({
        pid: process.pid,
        hostname: os.hostname(),
        startedAt,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      console.error(`${label} Heartbeat failed:`, message);
    }
  }

  async function poll() {
    try {
      const attached = await attachPendingNextReels();
      if (attached.bound > 0 || attached.failedAccounts > 0) {
        console.log(`${label} Next-reel attachment:`, attached);
      }
      await reconcileComments();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      console.error(`${label} Comment reconciliation failed:`, message);
    }
  }

  void heartbeat();
  const heartbeatTimer = setInterval(() => void heartbeat(), HEARTBEAT_INTERVAL_MS);
  // One sweep shortly after boot, then on a fixed interval.
  const firstPoll = setTimeout(() => void poll(), 10_000);
  const pollTimer = setInterval(() => void poll(), POLL_INTERVAL_MS);

  return {
    async stop() {
      clearInterval(heartbeatTimer);
      clearTimeout(firstPoll);
      clearInterval(pollTimer);
      await worker.close();
    },
  };
}
