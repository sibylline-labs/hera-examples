import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Effect from "effect/Effect"
import type { OrderLedger } from "./src/ledger.ts"

export default Alchemy.Stack(
  "OrderLedger",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    const events = yield* Cloudflare.Queues.Queue("OrderEvents")
    const deadLetters = yield* Cloudflare.Queues.Queue("OrderEventsDeadLetters")

    const orders = yield* Cloudflare.Worker("Orders", {
      main: "./src/worker.ts",
      compatibility: { date: "2026-11-24", flags: ["nodejs_compat"] },
      env: {
        LEDGER: Cloudflare.DurableObject<OrderLedger>("LEDGER", { className: "OrderLedger" }),
        EVENTS: events,
      },
    })

    yield* Cloudflare.Queues.Consumer("ConfirmOrders", {
      queueId: events.queueId,
      scriptName: orders.workerName,
      deadLetterQueue: deadLetters.queueName,
      settings: { maxRetries: 5, maxWaitTimeMs: 1000 },
    })

    return { url: orders.url }
  }),
)
