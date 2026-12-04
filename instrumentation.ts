/**
 * Runs once when the Next.js server starts. With EMBEDDED_WORKER=true it also
 * starts the DM worker in this process, for hosts that run one process per app
 * and no background workers (see docs/deploy-hostinger.md). Everywhere else the
 * worker runs as its own process (`npm run worker`) and this does nothing.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.EMBEDDED_WORKER !== "true") return;
  // `next build` loads this file too. A worker started there would hold the
  // build open on its Redis connection.
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  const { startEmbeddedWorker } = await import("./lib/worker/embedded");
  startEmbeddedWorker();
}
