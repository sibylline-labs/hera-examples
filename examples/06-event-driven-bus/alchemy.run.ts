import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { WakeInbox } from "./src/inbox.ts"

/** Binds a deployer's value only when it is set, so the Worker sees it as absent, never as "". */
const optional = <K extends string>(name: K) =>
  Config.option(Config.Redacted(name)).pipe(
    Config.map(Option.match({ onNone: () => ({}), onSome: (value) => ({ [name]: value }) })),
  )

export default Alchemy.Stack(
  "EventDrivenBus",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    // The names match src/flows.ts, where the producer and consumer flows state them.
    const events = yield* Cloudflare.Queues.Queue("WakeEvents", { name: "wake-events" })
    const deadLetters = yield* Cloudflare.Queues.Queue("WakeEventsDeadLetters", {
      name: "wake-events-dlq",
      messageRetentionPeriod: 14 * 24 * 60 * 60,
    })
    const worker = yield* Cloudflare.Worker("WakeRelay", {
      main: "./src/worker.ts",
      compatibility: { date: "2026-11-24", flags: ["nodejs_compat"] },
      env: {
        WAKE_EVENTS: events,
        WAKE_INBOX: Cloudflare.DurableObject<WakeInbox>("WakeInbox"),
        ...(yield* optional("WEBHOOK_SECRET")),
        ...(yield* optional("BUS_URL")),
        ...(yield* optional("BUS_TOKEN")),
      },
    })
    yield* Cloudflare.Queues.Consumer("WakeConsumer", {
      queueId: events.queueId,
      scriptName: worker.workerName,
      deadLetterQueue: deadLetters.queueName,
      settings: { batchSize: 10, maxRetries: 5, maxWaitTimeMs: 1000 },
    })
    return { url: worker.url }
  }),
)
