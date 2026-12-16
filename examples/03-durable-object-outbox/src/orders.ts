import { Hera, type HeraSqlClient } from "@sibylline-labs/hera"
import { type NewOrder, Order, OrderAlreadyRecorded, type OrderId, OrderNotFound, type OrderRecorded } from "./contract.ts"

/**
 * Writes each order and stages its event in one SQLite transaction. A duplicate id anywhere in the
 * list rolls back every row and every event before it, so no event exists without its order and no
 * order without its event. The commit arms the alarm that sends the events.
 */
export const recordOrders = Hera.fn("Orders.record")(function* (db: HeraSqlClient, orders: ReadonlyArray<NewOrder>) {
  return yield* db.transactWithOutbox(function* (tx) {
    for (const { orderId, amountCents } of orders) {
      const inserted = yield* tx.exec(
        "INSERT INTO orders (id, amount_cents) VALUES (?, ?) ON CONFLICT (id) DO NOTHING RETURNING id",
        [orderId, amountCents],
      )
      if (inserted.rows.length === 0) return yield* new OrderAlreadyRecorded({ orderId })
      // Derived from the order, so a resend carries the same id and the consumer can drop it.
      const event: OrderRecorded = { eventId: `order.recorded:${orderId}`, orgId: tx.orgId, orderId, amountCents }
      yield* tx.enqueueOutbox({ id: event.eventId, type: "order.recorded", payload: event })
    }
    return { recorded: orders.length }
  })
})

export const findOrder = Hera.fn("Orders.find")(function* (db: HeraSqlClient, orderId: OrderId) {
  // An object nobody has written to has no tables. Answer without creating any.
  if (!db.isInitialized()) return yield* new OrderNotFound({ orderId })
  const [order] = yield* db.query(
    "SELECT id AS orderId, amount_cents AS amountCents, confirmed_event_id AS confirmedEventId FROM orders WHERE id = ?",
    [orderId],
    Order,
  )
  if (order === undefined) return yield* new OrderNotFound({ orderId })
  return order
})

/**
 * Records the event that confirmed an order. Only an unconfirmed order takes one, so the first
 * delivery applies and a redelivery changes nothing.
 */
export const confirmOrder = Hera.fn("Orders.confirm")(function* (db: HeraSqlClient, orderId: OrderId, eventId: string) {
  yield* findOrder(db, orderId)
  const updated = yield* db.exec(
    "UPDATE orders SET confirmed_event_id = ? WHERE id = ? AND confirmed_event_id IS NULL RETURNING id",
    [eventId, orderId],
  )
  return { applied: updated.rows.length === 1 }
})
