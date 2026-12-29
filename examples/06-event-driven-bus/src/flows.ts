import { Hera } from "@sibylline-labs/hera"

/**
 * The event flows, stated once: the producer and consumer are typed from them. The queue names
 * match `alchemy.run.ts`, and `pragma.ts` states the same hops for the graph.
 */
export const wakesOut = Hera.defineEventProducer({ queue: "wake-events", emits: ["executor.event@1"] })

export const wakesIn = Hera.defineEventConsumer({
  queue: "wake-events",
  consumes: ["executor.event@1"],
  dead_letter_queue: "wake-events-dlq",
  role: "handle",
})

/** The outbound hop to the bus, sent over HTTPS by `nudge.ts`. */
export const nudgesOut = Hera.defineEventProducer({ to: "bus", emits: ["agent.nudge"] })
