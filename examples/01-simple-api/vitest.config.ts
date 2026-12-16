import { cloudflareTest } from "@cloudflare/vitest-plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: "./src/worker.ts",
      miniflare: { compatibilityDate: "2026-11-24", compatibilityFlags: ["nodejs_compat"] },
    }),
  ],
})
