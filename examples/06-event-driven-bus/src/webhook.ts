import * as Effect from "effect/Effect"
import { createHeraLogger, Hera, HeraError, HeraHttp } from "@sibylline-labs/hera"
import {
  parseExecutorWebhookDelivery,
  STANDARD_WEBHOOK_MAX_BODY_BYTES,
  verifyStandardWebhook,
} from "@sibylline-labs/agent-bus/core"
import { SERVICE } from "./contract.ts"
import type { Env } from "./env.ts"
import { wakesOut } from "./flows.ts"

const log = createHeraLogger({ service: SERVICE })
const wakes = Hera.queueProducer(wakesOut)

/** Reads the raw bytes, which the signature covers, and stops at the cap. */
const readDelivery = Hera.fn("Webhook.read")(function* (request: Request) {
  const body = yield* Effect.tryPromise({
    try: () => HeraHttp.readBytesBounded(request.body, STANDARD_WEBHOOK_MAX_BODY_BYTES),
    catch: () => HeraError.badRequest("Unreadable body"),
  })
  if (body.truncated) return yield* HeraError.payloadTooLarge()
  return body.bytes
})

/**
 * Verifies a delivery, maps it to a content-free envelope and queues it. Nothing is parsed before
 * the signature holds, and every refusal is the same 401: the reason goes to the log only.
 *
 * The inbound hop is plain HTTP with no Hera flow behind it, so a pragma declares its edge:
 *
 * @pragma:consumes
 *   from: executor
 *   consumes: [executor.app_event]
 *   role: relay
 */
export const receiveDelivery = Hera.fn("Webhook.receive")(function* (request: Request, env: Env) {
  const body = yield* readDelivery(request)
  const verified = yield* Effect.promise(() =>
    verifyStandardWebhook(env.WEBHOOK_SECRET ? [env.WEBHOOK_SECRET] : [], request.headers, body),
  )
  if (!verified.ok) {
    yield* log.warn("webhook.refused", { reason: verified.reason })
    return yield* HeraError.unauthorized("Invalid webhook signature", { code: "invalid_signature" })
  }

  const delivery = yield* Effect.promise(() =>
    parseExecutorWebhookDelivery(body, {
      webhookId: verified.headers.id,
      subscriptionId: verified.headers.subscriptionId,
    }),
  )
  switch (delivery.kind) {
    case "challenge":
      return HeraHttp.raw({ challenge: delivery.challenge })
    case "drop":
      // Signed but not an event we map. A 2xx, because sending it again would change nothing.
      yield* log.warn("webhook.dropped", { reason: delivery.reason })
      return HeraHttp.raw({ status: "ignored", reason: delivery.reason }, { status: 202 })
    case "event":
      yield* wakes.send(env.WAKE_EVENTS, "executor.event@1", delivery.envelope)
      return HeraHttp.raw({ status: "queued", delivery_id: delivery.envelope.delivery_id }, { status: 202 })
  }
})
