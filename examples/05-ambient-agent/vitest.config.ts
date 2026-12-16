import { cloudflareTest } from "@cloudflare/vitest-plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: "./test/fixture-worker.ts",
      miniflare: {
        compatibilityDate: "2026-11-24",
        compatibilityFlags: ["nodejs_compat"],
        durableObjects: { WATCHER: { className: "Watcher", useSQLite: true } },
        bindings: { WEBHOOK_SECRET: "whsec-test", ADMIN_TOKEN: "admin-test" },
      },
    }),
  ],
})
