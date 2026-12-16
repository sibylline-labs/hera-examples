import { Hera, HeraError, type HeraQueueBatch } from "@sibylline-labs/hera"
import { ledgerClient } from "./clients.ts"
import { OrderRecorded, SERVICE } from "./contract.ts"
import type { Env } from "./env.ts"

/**
 * Handles `order.recorded` by confirming the order in its org's ledger. The queue delivers at least
 * once; the ledger keeps the event id it confirmed, so a second delivery is a no-op.
 *
 * A body that does not decode fails the batch after the good messages are handled. The queue then
 * retries and dead-letters it instead of dropping it, and the good messages dedupe on the retry.
 */
export const confirmOrders = Hera.queueConsumer({
  name: "Orders.confirmRecorded",
  service: SERVICE,
  schema: OrderRecorded,
  handler: Hera.fn("Orders.confirmRecorded")(function* (batch: HeraQueueBatch<OrderRecorded>, env: Env) {
    for (const { body } of batch.messages) {
      yield* ledgerClient(env, body.orgId).confirm({ orderId: body.orderId, eventId: body.eventId })
    }
    if (batch.invalid.length > 0) return yield* HeraError.unprocessable("The batch holds an event this version cannot read")
  }),
})
