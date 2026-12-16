import { createExecutionContext, createMessageBatch, getQueueResult } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { Effect } from "effect"
import { describe, expect, it } from "vitest"
import worker from "../src/worker.ts"
import { client, ledger, org, recordAndHoldAlarm } from "./support.ts"

const event = (orgId: string) => ({ eventId: "order.recorded:ord_one", orgId, orderId: "ord_one", amountCents: 100 })

const deliver = async (...bodies: ReadonlyArray<unknown>) => {
  const messages = bodies.map((body, i) => ({ id: `m${i}`, timestamp: new Date(), attempts: 1, body }))
  const batch = createMessageBatch("order-events", messages)
  const ctx = createExecutionContext()
  await worker.queue(batch, env, ctx)
  return getQueueResult(batch, ctx)
}

const confirmedBy = async (orgId: ReturnType<typeof org>) =>
  (await Effect.runPromise(client.getOrder({ orgId, orderId: "ord_one" }))).confirmedEventId

describe("order.recorded consumer", () => {
  it("applies an event once and acknowledges its redelivery", async () => {
    const orgId = org(11)
    await recordAndHoldAlarm(orgId, [{ orderId: "ord_one", amountCents: 100 }])
    expect((await deliver(event(orgId))).ackAll).toBe(true)
    expect(await confirmedBy(orgId)).toBe("order.recorded:ord_one")
    expect((await deliver(event(orgId), event(orgId))).ackAll).toBe(true)
    expect(await ledger(orgId).confirm({ orderId: "ord_one", eventId: "order.recorded:ord_one" })).toMatchObject({
      ok: true,
      value: { applied: false },
    })
  })

  it("retries a batch that holds an unreadable event, after handling the rest", async () => {
    const orgId = org(12)
    await recordAndHoldAlarm(orgId, [{ orderId: "ord_one", amountCents: 100 }])
    const result = await deliver({ eventId: "order.recorded:ord_two" }, event(orgId))
    expect(result.ackAll).toBe(false)
    expect(result.retryBatch.retry).toBe(true)
    expect(await confirmedBy(orgId)).toBe("order.recorded:ord_one")
  })

  it("retries an event whose order the ledger does not hold", async () => {
    expect((await deliver(event(org(13)))).retryBatch.retry).toBe(true)
  })
})
