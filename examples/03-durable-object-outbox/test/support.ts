import { runInDurableObject } from "cloudflare:test"
import { env, exports } from "cloudflare:workers"
import { Hera, OrgId } from "@sibylline-labs/hera"
import { ordersClient } from "../src/clients.ts"
import type { OrderLedger } from "../src/ledger.ts"

/** The typed client over real Workers RPC, as a calling Worker would hold it. */
export const client = ordersClient(exports.OrdersRpc)

/** Each test uses its own org, so each has its own object and storage. */
export const org = (n: number) => OrgId.make(`org_01HZX8VQXZ9K0M1N2P3Q4R5S${String(n).padStart(2, "0")}`)

export const ledger = (orgId: OrgId) => Hera.getTenantStub(env.LEDGER, orgId, { useOrgPrefix: true })

/**
 * Records orders, then moves the platform alarm an hour out, so the test decides when the outbox
 * drains. Both happen in one turn of the object, before the alarm the commit armed can fire.
 */
export const recordAndHoldAlarm = (orgId: OrgId, orders: Parameters<OrderLedger["record"]>[0]["orders"]) =>
  runInDurableObject(ledger(orgId), async (instance, state) => {
    const result = await instance.record({ orders })
    const armedAt = await state.storage.getAlarm()
    if (armedAt !== null) await state.storage.setAlarm(Date.now() + 3_600_000)
    return { result, armedAt, pending: instance.getPendingOutboxRecords() }
  })
