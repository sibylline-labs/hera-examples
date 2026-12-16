import { env } from "cloudflare:workers"
import { describe, expect, it, vi } from "vitest"
import { type BusEnvelope, decodeBusEnvelope } from "@sibylline-labs/agent-bus/core"
import { appEvent, call, callWith, listWakes, nowSeconds, signedDelivery } from "./support.ts"

/** Records what the Worker would queue, so a refusal can prove that nothing was. */
const recorder = () => {
  const sent: BusEnvelope[] = []
  return { sent, binding: { send: async (body: BusEnvelope) => void sent.push(body) } }
}

describe("executor webhook on workerd", () => {
  // admits: integration: a signed delivery must cross the real queue into the inbox; no type joins those bindings.
  it("carries a signed delivery through the queue to a recorded wake", async () => {
    const res = await call(await signedDelivery(appEvent("evt_e2e"), "msg_e2e"))
    expect(res.status).toBe(202)
    await vi.waitFor(async () => {
      expect((await listWakes()).filter((w) => w.summary.includes("event_id=evt_e2e"))).toHaveLength(1)
    }, 5_000)
  })

  // admits: boundary-io: app payload data must not reach the queue; the envelope is built from untrusted JSON.
  it("queues one content-free envelope", async () => {
    const { sent, binding } = recorder()
    const res = await call(await signedDelivery(appEvent("evt_one"), "msg_one"), { WAKE_EVENTS: binding })
    expect(res.status).toBe(202)
    expect(sent).toHaveLength(1)
    expect(decodeBusEnvelope(sent[0]).ok).toBe(true)
    expect(sent[0]?.facts).toMatchObject({ app: "linear", event: "issue.create", event_id: "evt_one" })
    expect(JSON.stringify(sent[0])).not.toContain("confidential")
  })

  // admits: boundary-io: a forged, replayed or unverifiable delivery must be refused before anything is queued.
  it("answers 401 and queues nothing for a tampered, stale or unverifiable delivery", async () => {
    const { sent, binding } = recorder()
    const good = await signedDelivery(appEvent("evt_bad"), "msg_bad")
    const tampered = new Request(good.url, { method: "POST", headers: good.headers, body: JSON.stringify(appEvent("evt_x")) })
    const stale = await signedDelivery(appEvent("evt_bad"), "msg_bad", nowSeconds() - 3600)
    const unsigned = new Request(good.url, { method: "POST", body: "{}" })
    for (const request of [tampered, stale, unsigned]) {
      const res = await call(request, { WAKE_EVENTS: binding })
      expect(res.status).toBe(401)
      expect(await res.json()).toMatchObject({ code: "invalid_signature" })
    }
    const { WEBHOOK_SECRET: _unset, ...withoutSecret } = env
    const unconfigured = await callWith({ ...withoutSecret, WAKE_EVENTS: binding }, good)
    expect(unconfigured.status).toBe(401)
    expect(sent).toEqual([])
  })

  // admits: boundary-io: the sender reads the challenge back verbatim; an envelope around it fails the handshake.
  it("echoes a signed challenge and queues nothing", async () => {
    const { sent, binding } = recorder()
    const res = await call(await signedDelivery({ type: "verification", challenge: "c-123" }, "msg_c"), {
      WAKE_EVENTS: binding,
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ challenge: "c-123" })
    expect(sent).toEqual([])
  })

  // admits: boundary-io: a signed control message must get a 2xx, or the sender retries it for ever.
  it("acknowledges a signed message it cannot map", async () => {
    const { sent, binding } = recorder()
    const res = await call(await signedDelivery({ type: "ping" }, "msg_p"), { WAKE_EVENTS: binding })
    expect(res.status).toBe(202)
    expect(await res.json()).toEqual({ status: "ignored", reason: "control_message" })
    expect(sent).toEqual([])
  })
})
