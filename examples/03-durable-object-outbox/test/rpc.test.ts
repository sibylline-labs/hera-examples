import { runInDurableObject } from "cloudflare:test"
import { exports } from "cloudflare:workers"
import { Effect } from "effect"
import { describe, expect, it } from "vitest"
import { client, ledger, org } from "./support.ts"

describe("OrdersRpc over a service binding", () => {
  it("answers typed values and keeps each org's orders apart", async () => {
    const orders = [
      { orderId: "ord_one", amountCents: 100 },
      { orderId: "ord_two", amountCents: 200 },
    ]
    expect(await Effect.runPromise(client.recordOrders({ orgId: org(21), orders }))).toEqual({ recorded: 2 })
    const order = await Effect.runPromise(client.getOrder({ orgId: org(21), orderId: "ord_two" }))
    const amount: number = order.amountCents
    expect(amount).toBe(200)

    const other = await Effect.runPromise(Effect.flip(client.getOrder({ orgId: org(22), orderId: "ord_two" })))
    expect(other.code).toBe("order_not_found")
    // A read of an org nobody has written to creates no storage.
    await runInDurableObject(ledger(org(22)), (instance) => expect(instance.isInitialized()).toBe(false))
  })

  it("refuses input the schema rejects, before any object is reached", async () => {
    const badOrg = await Effect.runPromise(Effect.flip(client.getOrder({ orgId: "acme", orderId: "ord_one" })))
    expect(badOrg).toMatchObject({ code: "invalid_rpc_input", httpStatus: 400 })
    const empty = await Effect.runPromise(Effect.flip(client.recordOrders({ orgId: org(23), orders: [] })))
    expect(empty.code).toBe("invalid_rpc_input")
  })

  it("carries a domain error across both hops with its code, status and fields", async () => {
    const call = client.recordOrders({ orgId: org(24), orders: [{ orderId: "ord_one", amountCents: 100 }] })
    await Effect.runPromise(call)
    const error = await Effect.runPromise(Effect.flip(call))
    expect(error).toMatchObject({ code: "order_already_recorded", httpStatus: 409, fields: { orderId: "ord_one" } })
  })
})

describe("HTTP", () => {
  it("serves health and nothing else", async () => {
    expect((await exports.default.fetch("https://orders.test/healthz")).status).toBe(200)
    expect((await exports.default.fetch("https://orders.test/v1/orders")).status).toBe(404)
  })
})
