import { Hera } from "@sibylline-labs/hera"

/**
 * The event flows, stated once. The producer and consumer below are typed from them, and pragma
 * reads the same literals to draw the graph's edges, so no comment has to repeat them. Keep every
 * value a literal: pragma never runs this file. The queue names match `alchemy.run.ts`.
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
