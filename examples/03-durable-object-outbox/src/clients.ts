import { Hera, type OrgId } from "@sibylline-labs/hera"
import { OrdersCodes, SERVICE } from "./contract.ts"
import type { Env } from "./env.ts"
import type { OrderLedger } from "./ledger.ts"
import type { OrdersRpc } from "./rpc.ts"

/** The ledger's domain methods. The client offers these and not the base class's operator methods. */
type LedgerMethods = Pick<OrderLedger, "record" | "get" | "confirm">

/**
 * The org's ledger object, named `org:<OrgId>`. The stub is resolved per call, because a stub that
 * has thrown stays broken. `propagate` carries the request id and trace across the hop.
 */
export const ledgerClient = (env: Env, orgId: OrgId) =>
  Hera.rpcClient<LedgerMethods>(() => Hera.getTenantStub(env.LEDGER, orgId, { useOrgPrefix: true }), {
    service: SERVICE,
    codes: [OrdersCodes],
    propagate: true,
  })

/**
 * What a calling Worker uses over its service binding to `OrdersRpc`. Each method is an Effect of
 * the plain value. `codes` is what keeps `order_not_found` from arriving as `orders_unavailable`.
 *
 * The binding goes in as a thunk: a `ctx.exports` entrypoint is itself callable, so `rpcClient`
 * would take it for one and call it. The thunk is right for that and for an `env` binding.
 */
export const ordersClient = (binding: Pick<OrdersRpc, "recordOrders" | "getOrder">) =>
  Hera.rpcClient(() => binding, { service: SERVICE, codes: [OrdersCodes], propagate: true })
