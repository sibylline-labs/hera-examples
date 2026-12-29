import * as Schema from "effect/Schema"
import { HeraError, OrgId } from "@sibylline-labs/hera"

export const SERVICE = "orders"

export const OrderId = Schema.String.check(Schema.isPattern(/^ord_[a-z0-9]{3,32}$/u)).pipe(Schema.brand("OrderId"))
export type OrderId = typeof OrderId.Type

export const NewOrder = Schema.Struct({
  orderId: OrderId,
  amountCents: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100_000_000 })),
})
export type NewOrder = typeof NewOrder.Type

/** An order as the ledger stores it. `confirmedEventId` is null until the queue consumer has handled its event. */
export const Order = Schema.Struct({
  orderId: OrderId,
  amountCents: Schema.Int,
  confirmedEventId: Schema.NullOr(Schema.String),
})
export type Order = typeof Order.Type

/** One call commits every order in the list, or none of them. */
const orders = Schema.Array(NewOrder).check(Schema.isMinLength(1), Schema.isMaxLength(10))

// What the tenant object takes. No org here: the object's own name is the org it serves.
export const LedgerRecord = Schema.Struct({ orders })
export const LedgerGet = Schema.Struct({ orderId: OrderId })
export const LedgerConfirm = Schema.Struct({ orderId: OrderId, eventId: Schema.NonEmptyString })

// What another Worker sends. `orgId` is branded by this decode and then picks the object.
export const RecordOrders = Schema.Struct({ orgId: OrgId, orders })
export const GetOrder = Schema.Struct({ orgId: OrgId, orderId: OrderId })

/** The event on the queue. Delivery is at-least-once, so consumers dedupe on `eventId`. */
export const OrderRecorded = Schema.Struct({
  eventId: Schema.NonEmptyString,
  orgId: OrgId,
  orderId: OrderId,
  amountCents: Schema.Int,
})
export type OrderRecorded = typeof OrderRecorded.Type

/** The failure codes this service owns. A caller that passes this registry to `Hera.rpcClient` keeps them. */
export const OrdersCodes = HeraError.codes("orders", {
  order_already_recorded: { status: 409, publicMessage: "An order with that id is already recorded" },
  order_not_found: { status: 404, publicMessage: "No order has that id" },
})

export class OrderAlreadyRecorded extends OrdersCodes.define("OrderAlreadyRecorded", {
  code: "order_already_recorded",
  fields: { orderId: Schema.String },
}) {}

export class OrderNotFound extends OrdersCodes.define("OrderNotFound", {
  code: "order_not_found",
  fields: { orderId: Schema.String },
}) {}
