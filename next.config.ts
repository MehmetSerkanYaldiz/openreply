import type { NextConfig } from "next";

// Small hosts (Hostinger's Node.js plans: 1 CPU, about 2 GB of memory) run out
// of room with the default build, which peaks near 2 GB. `npm run
// build:hostinger` sets LOW_MEMORY_BUILD=true to trade build speed and the
// React Compiler's automatic memoization for a smaller footprint. Type
// checking is skipped there too: run `npm run typecheck` before you deploy.
const lowMemoryBuild = process.env.LOW_MEMORY_BUILD === "true";

const nextConfig: NextConfig = {
  reactCompiler: !lowMemoryBuild,
  turbopack: {
    root: process.cwd(),
  },
  ...(lowMemoryBuild && {
    typescript: { ignoreBuildErrors: true },
    productionBrowserSourceMaps: false,
    experimental: {
      cpus: 1,
      serverSourceMaps: false,
      turbopackMemoryLimit: 512 * 1024 * 1024,
      // Run PostCSS/Tailwind in worker threads instead of child processes that
      // connect back over a local socket, which Hostinger's build sandbox
      // does not allow ("node process exited before we could connect to it").
      turbopackPluginRuntimeStrategy: "workerThreads",
    },
  }),
};

export default nextConfig;
