/**
 * What this service accepts and calls. `pragma` draws the graph from these declarations, so they
 * follow `src/flows.ts`, `src/worker.ts` and the queue names in `alchemy.run.ts`.
 */
import { defineArchetype, defineClient, defineDoor, defineKey, defineService } from "@sibylline-labs/pragma"

const Relay = defineArchetype("Relay", {
  summary: "Takes a signed delivery, queues it and nudges a bus. It owns no domain object.",
  graph: { owns: { maxDomains: 0 }, keys: { allowCategories: ["auth", "routing", "signing"] } },
  overrides: { mode: "deny" },
})

export default defineService("wake-relay", {
  archetype: Relay,
  keys: [
    defineKey({ name: "WEBHOOK_SECRET", category: "signing" }),
    defineKey({ name: "BUS_URL", category: "routing" }),
    defineKey({ name: "BUS_TOKEN", category: "auth" }),
  ],
  doors: {
    webhook: defineDoor({
      door: "srn:door:wake-relay/webhook-executor",
      exposure: "webhook",
      via: "https",
      accepts: ["srn:obj:wake-relay/Delivery#raw@1"],
    }),
    api: defineDoor({
      door: "srn:door:wake-relay/api",
      exposure: "public",
      via: "https",
      accepts: ["srn:obj:http/raw@1"],
      open: { because: "a demo listing of content-free wake summaries" },
    }),
    wakes: defineDoor({
      door: "srn:door:wake-relay/wakes-in",
      exposure: "queue",
      from: "srn:res:cloudflare/queue/wake-events",
      accepts: ["srn:obj:wake-relay/Delivery#verified@1"],
    }),
  },
  clients: {
    queue: defineClient({
      to: "srn:res:cloudflare/queue/wake-events",
      via: "queue:push",
      from: "srn:door:wake-relay/webhook-executor",
      in: ["srn:obj:wake-relay/Delivery#verified@1"],
    }),
    deadLetters: defineClient({
      to: "srn:res:cloudflare/queue/wake-events-dlq",
      via: "queue:push",
      from: "srn:door:wake-relay/wakes-in",
      in: ["srn:obj:wake-relay/Delivery#verified@1"],
    }),
    bus: defineClient({
      to: "srn:svc:bus",
      via: "https",
      from: "srn:door:wake-relay/wakes-in",
      in: ["srn:obj:wake-relay/Delivery#verified@1"],
    }),
  },
})
