import { env } from "cloudflare:workers"
import { signStandardWebhook } from "@sibylline-labs/agent-bus/core"
import type { Wake } from "../src/contract.ts"
import worker from "../src/worker.ts"
import type { Env } from "../src/env.ts"

export const nowSeconds = () => Math.floor(Date.now() / 1000)

/** An Executor app event. `data.payload` stands for app content that must never leave the webhook. */
export const appEvent = (eventId: string, event = "issue.create") => ({
  name: "executor.app_event",
  eventId,
  timestamp: "2026-11-24T10:00:00.000Z",
  data: { app: "linear", event, payload: { title: "confidential title" } },
})

/** A delivery signed as the sender would sign it, at `timestamp`. */
export const signedDelivery = async (body: unknown, webhookId: string, timestamp = nowSeconds()) => {
  const raw = JSON.stringify(body)
  return new Request("https://relay.test/v1/webhooks/executor", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": webhookId,
      "webhook-timestamp": String(timestamp),
      "webhook-signature": await signStandardWebhook(env.WEBHOOK_SECRET!, webhookId, timestamp, raw),
    },
    body: raw,
  })
}

/** The Worker's fetch handler over exactly `bindings`. */
export const callWith = (bindings: Env, request: Request): Promise<Response> =>
  worker.fetch(request as Parameters<typeof worker.fetch>[0], bindings)

/** The Worker's fetch handler over the test bindings plus `overrides`. */
export const call = (request: Request, overrides: Partial<Env> = {}) => callWith({ ...env, ...overrides }, request)

export const listWakes = async (): Promise<ReadonlyArray<Wake>> => {
  const res = await call(new Request("https://relay.test/v1/wakes"))
  return ((await res.json()) as { data: { wakes: ReadonlyArray<Wake> } }).data.wakes
}
