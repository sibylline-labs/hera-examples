import { WorkerEntrypoint } from "cloudflare:workers"
import { Hera, type HeraRpcInvokeMeta } from "@sibylline-labs/hera"
import { ledgerClient } from "./clients.ts"
import { GetOrder, RecordOrders, SERVICE } from "./contract.ts"
import type { Env } from "./env.ts"

/**
 * The typed door other Workers call. Only a service binding reaches it, never the internet. It
 * checks that `orgId` is well formed, not that the caller may act for that org: the calling Worker
 * must have authenticated its user first.
 */
export class OrdersRpc extends WorkerEntrypoint<Env> {
  readonly #recordOrders = Hera.rpcMethod({
    name: "recordOrders",
    service: SERVICE,
    input: RecordOrders,
    handler: ({ orgId, orders }) => ledgerClient(this.env, orgId).record({ orders }),
  })

  readonly #getOrder = Hera.rpcMethod({
    name: "getOrder",
    service: SERVICE,
    input: GetOrder,
    handler: ({ orgId, orderId }) => ledgerClient(this.env, orgId).get({ orderId }),
  })

  recordOrders(input: typeof RecordOrders.Encoded, meta?: HeraRpcInvokeMeta) {
    return this.#recordOrders(input, meta)
  }

  getOrder(input: typeof GetOrder.Encoded, meta?: HeraRpcInvokeMeta) {
    return this.#getOrder(input, meta)
  }
}
