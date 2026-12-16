import { cloudflareTest } from "@cloudflare/vitest-plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    projects: [
      {
        // The Worker route, on workerd.
        plugins: [
          cloudflareTest({
            main: "./src/worker.ts",
            miniflare: { compatibilityDate: "2026-11-24", compatibilityFlags: ["nodejs_compat"] },
          }),
        ],
        test: { name: "route", include: ["test/route.test.ts"] },
      },
      // The CLI, in Node: the same contract, run as a binary would run it.
      { test: { name: "cli", include: ["test/cli.test.ts"], environment: "node" } },
    ],
  },
})
