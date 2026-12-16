import { cloudflareTest } from "@cloudflare/vitest-plugin"
import { defineConfig } from "vitest/config"

/** Every request the Worker sends out lands here, so a test reads back exactly what would have left. */
const sent: Array<{ url: string; body: string }> = []

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: "./test/fixture-worker.ts",
      miniflare: {
        compatibilityDate: "2026-11-24",
        compatibilityFlags: ["nodejs_compat"],
        durableObjects: { AGENTS: { className: "NotesAgent", useSQLite: true } },
        bindings: {
          RUNS_API_KEY: "test-api-key",
          CF_ACCOUNT_ID: "acct",
          AI_GATEWAY_ID: "gateway",
          GEMINI_API_KEY: "test-key",
          LOGFIRE_BASE_URL: "https://otlp.test",
          LOGFIRE_WRITE_TOKEN: "test-write-token",
          ALCHEMY_STAGE: "test",
        },
        outboundService: async (request) => {
          if (request.url === "https://sent.test/") return Response.json(sent)
          sent.push({ url: request.url, body: await request.text() })
          return Response.json({})
        },
      },
    }),
  ],
})
