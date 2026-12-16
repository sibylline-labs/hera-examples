import { Hera, HeraOutbox, type HeraRpcInvokeMeta } from "@sibylline-labs/hera"
import { LedgerConfirm, LedgerGet, LedgerRecord, SERVICE } from "./contract.ts"
import type { Env } from "./env.ts"
import { MIGRATIONS } from "./migrations.ts"
import { confirmOrder, findOrder, recordOrders } from "./orders.ts"

/**
 * One SQLite object per org. Its name carries the org id, so one org's orders never share storage
 * with another's, and an object without a valid org name refuses to start.
 *
 * Each public method is a `Hera.rpcMethod`: it decodes its input and answers an envelope, so a
 * domain error keeps its code across Workers RPC, where a thrown class would not survive.
 */
export class OrderLedger extends Hera.TenantDurableObject.configure<Env>({
  service: SERVICE,
  migrations: MIGRATIONS,
  // Sends to `env.EVENTS`. `trace` is safe because the only consumer is a `Hera.queueConsumer`.
  deliverOutboxBatch: HeraOutbox.queueSink({ trace: true }),
}) {
  readonly #record = Hera.rpcMethod({
    name: "record",
    service: SERVICE,
    input: LedgerRecord,
    handler: ({ orders }) => recordOrders(this.db, orders),
  })

  readonly #get = Hera.rpcMethod({
    name: "get",
    service: SERVICE,
    input: LedgerGet,
    handler: ({ orderId }) => findOrder(this.db, orderId),
  })

  readonly #confirm = Hera.rpcMethod({
    name: "confirm",
    service: SERVICE,
    input: LedgerConfirm,
    handler: ({ orderId, eventId }) => confirmOrder(this.db, orderId, eventId),
  })

  record(input: typeof LedgerRecord.Encoded, meta?: HeraRpcInvokeMeta) {
    return this.#record(input, meta)
  }

  get(input: typeof LedgerGet.Encoded, meta?: HeraRpcInvokeMeta) {
    return this.#get(input, meta)
  }

  confirm(input: typeof LedgerConfirm.Encoded, meta?: HeraRpcInvokeMeta) {
    return this.#confirm(input, meta)
  }
}
