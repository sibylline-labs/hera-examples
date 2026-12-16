import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { Effect } from "effect"
import { describe, expect, it, vi } from "vitest"
import { OrderLedger } from "../src/ledger.ts"
import { MIGRATIONS } from "../src/migrations.ts"
import { client, ledger, org, recordAndHoldAlarm } from "./support.ts"

const columns = (state: DurableObjectState) =>
  state.storage.sql.exec("SELECT name FROM pragma_table_info('orders')").toArray().map((row) => row.name)

describe("ledger migrations", () => {
  it("gives a new object every column with its first write", async () => {
    await recordAndHoldAlarm(org(1), [{ orderId: "ord_one", amountCents: 100 }])
    await runInDurableObject(ledger(org(1)), (instance, state) => {
      expect(columns(state)).toEqual(["id", "amount_cents", "confirmed_event_id"])
      expect(instance.getAppliedMigrations().map((m) => m.version)).toEqual([1, 2])
    })
  })

  it("upgrades an object written by version 1 and keeps its rows", async () => {
    const stub = ledger(org(2))
    await runInDurableObject(stub, async (_instance, state) => {
      const v1 = new OrderLedger(state, env, { migrations: MIGRATIONS.slice(0, 1) })
      await Effect.runPromise(v1.db.exec("INSERT INTO orders (id, amount_cents) VALUES ('ord_old', 250)"))
      expect(columns(state)).toEqual(["id", "amount_cents"])
    })
    await evictDurableObject(stub)
    // The next call wakes the current build, which migrates before it answers.
    const order = await Effect.runPromise(client.getOrder({ orgId: org(2), orderId: "ord_old" }))
    expect(order).toEqual({ orderId: "ord_old", amountCents: 250, confirmedEventId: null })
  })
})

describe("transactional outbox", () => {
  it("commits a row and its event together and arms the alarm", async () => {
    const { result, armedAt, pending } = await recordAndHoldAlarm(org(3), [{ orderId: "ord_one", amountCents: 100 }])
    expect(result).toEqual({ ok: true, value: { recorded: 1 } })
    expect(armedAt).not.toBeNull()
    expect(pending.map((record) => record.payload)).toEqual([
      { eventId: "order.recorded:ord_one", orgId: org(3), orderId: "ord_one", amountCents: 100 },
    ])
  })

  it("rolls back the rows and events already written when a later order fails", async () => {
    await recordAndHoldAlarm(org(4), [{ orderId: "ord_one", amountCents: 100 }])
    const { result, pending } = await recordAndHoldAlarm(org(4), [
      { orderId: "ord_two", amountCents: 200 },
      { orderId: "ord_one", amountCents: 100 },
    ])
    expect(result).toMatchObject({ ok: false, status: 409, code: "order_already_recorded" })
    expect(pending.map((record) => record.id)).toEqual(["order.recorded:ord_one"])
    const missing = await Effect.runPromise(Effect.flip(client.getOrder({ orgId: org(4), orderId: "ord_two" })))
    expect(missing.code).toBe("order_not_found")
  })

  it("drains through the alarm to the queue, and the consumer confirms the order", async () => {
    const orgId = org(5)
    await recordAndHoldAlarm(orgId, [{ orderId: "ord_one", amountCents: 100 }])
    expect(await runDurableObjectAlarm(ledger(orgId))).toBe(true)
    await runInDurableObject(ledger(orgId), (instance) => expect(instance.getPendingOutboxRecords()).toEqual([]))
    await vi.waitFor(async () => {
      const order = await Effect.runPromise(client.getOrder({ orgId, orderId: "ord_one" }))
      expect(order.confirmedEventId).toBe("order.recorded:ord_one")
    }, 5000)
  })
})
