import { generateWebhookSecret } from "@sibylline-labs/agent-bus/core"
import { cloudflareTest } from "@cloudflare/vitest-plugin"
import { defineConfig } from "vitest/config"

/**
 * Stands in for the internet: every `fetch` the Worker makes lands here. `GET /__drain` answers what
 * was captured since the last drain, so a test can assert that a request was made, or that none was.
 */
const captured: Array<{ url: string; method: string; authorization: string | null; body: string }> = []

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: "./src/worker.ts",
      miniflare: {
        compatibilityDate: "2026-11-24",
        compatibilityFlags: ["nodejs_compat"],
        bindings: { WEBHOOK_SECRET: generateWebhookSecret() },
        durableObjects: { WAKE_INBOX: { className: "WakeInbox", useSQLite: true } },
        queueProducers: { WAKE_EVENTS: "wake-events" },
        queueConsumers: { "wake-events": { maxBatchTimeout: 0.05 } },
        outboundService: async (request) => {
          const url = new URL(request.url)
          if (url.pathname === "/__drain") return Response.json(captured.splice(0)) as never
          captured.push({
            url: request.url,
            method: request.method,
            authorization: request.headers.get("authorization"),
            body: await request.text(),
          })
          return new Response("{}", { status: url.hostname === "down.bus.test" ? 503 : 202 }) as never
        },
      },
    }),
  ],
})
