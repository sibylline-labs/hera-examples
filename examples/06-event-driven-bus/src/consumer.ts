import { Hera, type HeraQueueBatch } from "@sibylline-labs/hera"
import type { BusEnvelope } from "@sibylline-labs/agent-bus/core"
import { Envelope, SERVICE } from "./contract.ts"
import type { Env } from "./env.ts"
import { wakesIn } from "./flows.ts"
import { inboxClient } from "./inbox.ts"
import { nudge } from "./nudge.ts"

/**
 * Records each event once, then nudges the bus. The wake is written before the nudge, and the nudge
 * is settled after it, so a failure between them retries the nudge and never loses the wake.
 *
 * A body that fails `schema` arrives in `batch.invalid`, already logged without its values. It is
 * acknowledged with the batch, so one bad message cannot hold back the good ones.
 */
export const consumeWakes = Hera.queueConsumer({
  name: "Wakes.consume",
  service: SERVICE,
  flow: wakesIn,
  schema: Envelope,
  handler: Hera.fn("Wakes.consume")(function* (batch: HeraQueueBatch<BusEnvelope>, env: Env) {
    const inbox = inboxClient(env)
    for (const { body } of batch.messages) {
      const wake = yield* inbox.record(body)
      if (wake.nudge !== "none") continue
      const outcome = yield* nudge(env, wake)
      if (outcome !== "none") yield* inbox.settleNudge({ seq: wake.seq, nudge: outcome })
    }
  }),
})
