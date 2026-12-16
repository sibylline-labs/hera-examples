import { cloudflareTest } from "@cloudflare/vitest-plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: "./src/worker.ts",
      miniflare: {
        compatibilityDate: "2026-11-24",
        compatibilityFlags: ["nodejs_compat"],
        durableObjects: { LEDGER: { className: "OrderLedger", useSQLite: true } },
        queueProducers: { EVENTS: "order-events" },
        // The Worker consumes its own queue, as in alchemy.run.ts.
        queueConsumers: { "order-events": { maxBatchTimeout: 0.05, maxRetries: 2 } },
      },
    }),
  ],
})
