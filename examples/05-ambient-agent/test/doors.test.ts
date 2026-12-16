import { env, exports } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { routes } from "../src/worker.ts"
import { newOrg, org, request, signed } from "./support.ts"

const delivery = () => ({
  id: "evt_1",
  orgId: newOrg(),
  room: "room",
  guests: 0,
  event: { type: "message", author: "ana", bot: false, text: "hello" },
})
const unset = { WATCHER: env.WATCHER }

describe("the event door", () => {
  // admits: boundary-io: an unsigned or re-timed delivery must never reach a Watcher; only a real HMAC shows it.
  it("answers 401 to a bad, missing, stale or re-timed signature", async () => {
    const good = await signed(delivery())
    const retimed = new Request(good, { headers: { ...Object.fromEntries(good.headers), "x-chat-timestamp": String(Date.now() + 1) } })
    const refused = [
      await signed(delivery(), "another-secret"),
      request("/v1/events", { method: "POST", body: JSON.stringify(delivery()) }),
      await signed(delivery(), "whsec-test", Date.now() - 600_000),
      retimed,
    ]
    for (const each of refused) {
      const res = await exports.default.fetch(each)
      expect(res.status).toBe(401)
      expect(await res.json()).toMatchObject({ code: "invalid_signature" })
    }
  })

  // admits: boundary-io: a signed body is still untrusted input; a bad org id must not name a Durable Object.
  it("answers 400 to a signed body it cannot read", async () => {
    for (const body of [{ hello: "world" }, { ...delivery(), orgId: "acme" }, "text"]) {
      expect((await exports.default.fetch(await signed(body))).status).toBe(400)
    }
  })
})

describe("the operator door", () => {
  // admits: boundary-io: the operator routes move a room's permissions, so every wrong caller must be refused.
  it("answers 401 without the right bearer and a well-formed org", async () => {
    const { orgId } = org()
    const refused: ReadonlyArray<Record<string, string>> = [
      {},
      { "x-org-id": orgId },
      { authorization: "Bearer wrong", "x-org-id": orgId },
      { authorization: "admin-test", "x-org-id": orgId },
      { authorization: "Bearer admin-test", "x-org-id": "acme" },
    ]
    for (const path of ["/v1/scopes/room/posture", "/v1/proposals/post_1/confirm"]) {
      for (const headers of refused) {
        const init = { method: "POST", headers, body: JSON.stringify({ posture: "propose" }) }
        expect((await exports.default.fetch(request(path, init))).status).toBe(401)
      }
    }
  })

  // admits: boundary-io: a posture the pipeline does not honour must be refused, not stored.
  it("answers 400 to a posture it does not offer", async () => {
    expect((await org().posture("autonomous_safe")).status).toBe(400)
  })
})

describe("with no secret set", () => {
  // admits: boundary-io: an unset secret must close the doors, never open them, and leave health up.
  it("serves health, and refuses events and operators", async () => {
    const serve = routes(unset)
    expect((await serve(request("/healthz"))).status).toBe(200)
    expect((await serve(await signed(delivery()))).status).toBe(401)
    const operator = { authorization: "Bearer admin-test", "x-org-id": newOrg() }
    const confirm = await serve(request("/v1/proposals/post_1/confirm", { method: "POST", headers: operator }))
    expect(confirm.status).toBe(503)
    expect(await confirm.json()).toMatchObject({ code: "secret_unconfigured" })
  })
})
