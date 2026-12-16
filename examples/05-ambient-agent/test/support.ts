import { env, exports } from "cloudflare:workers"
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test"
import type { Decision, Post } from "../src/journal.ts"
import type { Watcher } from "./fixture-worker.ts"

/** A fresh org per test: its Watcher starts empty, so no test sees another's events. */
export const newOrg = () => {
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
  const ulid = Array.from(crypto.getRandomValues(new Uint8Array(25)), (byte) => alphabet[byte % 32]).join("")
  return `org_0${ulid}`
}

export const request = (path: string, init?: RequestInit) => new Request(`https://ambient.test${path}`, init)

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("")

/** A delivery signed as the platform signs it: HMAC-SHA-256 over `<timestamp>.<body>`. */
export const signed = async (delivery: unknown, secret = "whsec-test", timestamp = Date.now()) => {
  const body = JSON.stringify(delivery)
  const encode = (text: string) => new TextEncoder().encode(text)
  const key = await crypto.subtle.importKey("raw", encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  const signature = hex(await crypto.subtle.sign("HMAC", key, encode(`${timestamp}.${body}`)))
  return request("/v1/events", {
    method: "POST",
    headers: { "x-chat-timestamp": String(timestamp), "x-chat-signature": `sha256=${signature}` },
    body,
  })
}

export interface Report {
  readonly policy: { readonly posture: string; readonly storedPosture: string; readonly workFloor: number; readonly replyFloor: number }
  readonly settings: string
  readonly decisions: ReadonlyArray<Decision>
  readonly posts: ReadonlyArray<Post>
}

/** One org driven through the Worker's routes, with the Watcher's clock and alarm in the test's hands. */
export const org = (orgId = newOrg()) => {
  const stub = env.WATCHER.get(env.WATCHER.idFromName(orgId))
  let sent = 0
  const send = async (delivery: object) => {
    const res = await exports.default.fetch(await signed({ id: `evt_${++sent}`, orgId, room: "room", guests: 0, ...delivery }))
    const body = (await res.json()) as { status: string }
    return { http: res.status, status: body.status }
  }
  const operator = (path: string, body?: unknown) =>
    exports.default.fetch(
      request(path, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: "Bearer admin-test", "x-org-id": orgId },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const inside = <A>(use: (watcher: Watcher, state: DurableObjectState) => A | Promise<A>) => runInDurableObject(stub, use)
  return {
    orgId,
    send,
    say: (text: string, over: object = {}) =>
      send({ event: { type: "message", author: "ana", bot: false, text }, ...over }),
    react: (ref: string, emoji: string, over: object = {}) => send({ event: { type: "reaction", ref, emoji }, ...over }),
    operator,
    inside,
    posture: (posture: string) => operator("/v1/scopes/room/posture", { posture }),
    confirm: (ref: string) => operator(`/v1/proposals/${ref}/confirm`, {}),
    report: async () => ((await (await operator("/v1/scopes/room")).json()) as { data: Report }).data,
    /** Moves the Watcher's clock forward, then runs its alarm now. */
    tick: async (ms: number) => {
      await inside((watcher) => void (watcher.clock.aheadMs += ms))
      return runDurableObjectAlarm(stub)
    },
    /** Rows of one of the Watcher's own tables. */
    rows: (sql: string) => inside((_, state) => state.storage.sql.exec(sql).toArray()),
  }
}
