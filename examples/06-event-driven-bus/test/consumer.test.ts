import { createExecutionContext, createMessageBatch, getQueueResult } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { beforeEach, describe, expect, it } from "vitest"
import { type BusEnvelope, parseExecutorWebhookDelivery, refuseSecretPrefixes } from "@sibylline-labs/agent-bus/core"
import worker from "../src/worker.ts"
import type { Env } from "../src/env.ts"
import { appEvent, listWakes } from "./support.ts"

interface Captured {
  readonly url: string
  readonly method: string
  readonly authorization: string | null
  readonly body: string
}

const BUS = { BUS_URL: "https://bus.test", BUS_TOKEN: "test-token" }

const envelope = async (eventId: string, webhookId: string, event?: string): Promise<BusEnvelope> => {
  const delivery = await parseExecutorWebhookDelivery(JSON.stringify(appEvent(eventId, event)), { webhookId })
  if (delivery.kind !== "event") throw new Error(`not an event: ${delivery.kind}`)
  return delivery.envelope
}

/** Runs the Worker's queue handler over `bodies` and answers how the batch settled. */
const consume = async (bodies: ReadonlyArray<unknown>, overrides: Partial<Env> = {}) => {
  const batch = createMessageBatch(
    "wake-events",
    bodies.map((body, i) => ({ id: `m${i}`, timestamp: new Date(), attempts: 1, body })),
  )
  const ctx = createExecutionContext()
  await worker.queue(batch, { ...env, ...overrides }, ctx)
  return getQueueResult(batch, ctx)
}

/** The requests the Worker sent out since the last drain (captured in vitest.config.ts). */
const drain = async () => (await (await fetch("https://capture.test/__drain")).json()) as ReadonlyArray<Captured>
const wakesFor = async (eventId: string) => (await listWakes()).filter((w) => w.summary.includes(`event_id=${eventId} `))

beforeEach(async () => void (await drain()))

describe("wake consumer on workerd", () => {
  // admits: integration: at-least-once delivery must record once, under a new webhook id too.
  it("acks a batch and records a redelivered event once", async () => {
    const first = await envelope("evt_a", "msg_a1")
    expect((await consume([first, await envelope("evt_b", "msg_b")])).ackAll).toBe(true)
    expect((await consume([first])).ackAll).toBe(true)
    expect((await consume([await envelope("evt_a", "msg_a2")])).ackAll).toBe(true)
    expect(await wakesFor("evt_a")).toHaveLength(1)
    expect(await wakesFor("evt_b")).toHaveLength(1)
  })

  // admits: integration: one undecodable body must not stall or drop the good messages beside it.
  it("settles an undecodable body with its batch", async () => {
    const result = await consume([{ envelope: "unknown@9" }, await envelope("evt_c", "msg_c")])
    expect(result).toMatchObject({ ackAll: true, retryBatch: { retry: false } })
    expect(await wakesFor("evt_c")).toHaveLength(1)
  })

  // admits: integration: with the bus unset or half set nothing may leave the Worker, not even to a default host.
  it("sends nothing unless both bus values are set", async () => {
    await consume([await envelope("evt_d", "msg_d")])
    await consume([await envelope("evt_e", "msg_e")], { BUS_URL: BUS.BUS_URL })
    await consume([await envelope("evt_f", "msg_f")], { BUS_TOKEN: BUS.BUS_TOKEN })
    expect(await drain()).toEqual([])
    expect(await wakesFor("evt_f")).toMatchObject([{ nudge: "none" }])
  })

  // admits: boundary-io: the published request is the bus's wire contract, and must go out once per event.
  it("publishes one agent.nudge per event", async () => {
    const event = await envelope("evt_g", "msg_g")
    await consume([event], BUS)
    await consume([event], BUS)
    const sent = await drain()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      url: "https://bus.test/v1/bus/publish",
      method: "POST",
      authorization: "Bearer test-token",
    })
    const [wake] = await wakesFor("evt_g")
    expect(wake?.nudge).toBe("sent")
    expect(JSON.parse(sent[0]!.body)).toEqual({
      id: event.delivery_id,
      message: {
        channel: "bus-channel@1",
        kind: "agent.nudge",
        to: "lane:wakes",
        delivery: "queue",
        body: wake?.summary,
        reply_to: null,
      },
    })
    expect(refuseSecretPrefixes(sent[0]!.body).ok).toBe(true)
  })

  // admits: integration: a failed publish must retry the batch and still nudge later, or the wake is silently lost.
  it("retries a failed publish without recording the wake twice", async () => {
    const event = await envelope("evt_h", "msg_h")
    const failed = await consume([event], { ...BUS, BUS_URL: "https://down.bus.test" })
    expect(failed).toMatchObject({ ackAll: false, retryBatch: { retry: true } })
    expect(await wakesFor("evt_h")).toMatchObject([{ nudge: "none" }])
    expect((await consume([event], BUS)).ackAll).toBe(true)
    expect(await wakesFor("evt_h")).toMatchObject([{ nudge: "sent" }])
  })

  // admits: integration: an event id shaped like a credential must neither leave the Worker nor retry for ever.
  it("records but does not publish text that looks like a credential", async () => {
    const result = await consume([await envelope("evt_i", "msg_i", "issue.ghp_abcdefghijkl")], BUS)
    expect(result.ackAll).toBe(true)
    expect(await drain()).toEqual([])
    expect(await wakesFor("evt_i")).toMatchObject([{ nudge: "refused" }])
  })
})
