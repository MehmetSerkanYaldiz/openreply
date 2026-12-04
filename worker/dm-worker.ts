import { startWorkerRuntime } from "@/lib/worker/runtime";

const runtime = startWorkerRuntime();

async function shutdown(signal: string) {
  console.log(`[DM Worker] ${signal} received, closing worker`);
  await runtime.stop();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
