import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Hera, HeraError, HeraWebhook } from "@sibylline-labs/hera"
import type { AmbientConsumer, HeraAmbientFeedback, HeraAmbientTrust } from "@sibylline-labs/hera/ambient"
import { ChatDelivery } from "./contract.ts"

/** What one buffered message holds until its burst is settled. The window treats it as opaque text. */
export const StagedMessage = Schema.Struct({
  author: Schema.String,
  text: Schema.String,
  trust: Schema.Literals(["internal", "external"]),
})
export type StagedMessage = typeof StagedMessage.Type

/** Only a room the platform says has no guests is internal. An absent count is external. */
const trustOf = (delivery: ChatDelivery): HeraAmbientTrust => (delivery.guests === 0 ? "internal" : "external")

/** Stage 1: one platform's delivery in the window's terms, with the trust of its room. */
export const consumer: AmbientConsumer<ChatDelivery> = {
  normalise: Hera.fn("Consumer.normalise")(function* (delivery: ChatDelivery) {
    const { event } = delivery
    const base = { eventId: delivery.id, scope: delivery.room, trust: trustOf(delivery) }
    if (event.type === "reaction") return base
    if (event.bot) return null
    const payload = JSON.stringify({ author: event.author, text: event.text, trust: base.trust })
    return { ...base, thread: event.thread ?? null, message: { payload } }
  }),
}

/** One reaction to a post of the agent's. */
export interface PostFeedback {
  readonly ref: string
  readonly feedback: HeraAmbientFeedback
}

/** How a reaction reads as feedback on the agent's post; `null` for one that says nothing. */
export const feedbackOf = ({ event }: ChatDelivery): PostFeedback | null => {
  if (event.type !== "reaction") return null
  if (event.emoji === "+1") return { ref: event.ref, feedback: "positive" }
  return event.emoji === "-1" ? { ref: event.ref, feedback: "negative" } : null
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** The signed bytes are `<timestamp>.<body>`, so a captured delivery cannot be replayed with a new time. */
const signedPayload = (timestamp: string, body: Uint8Array) => encoder.encode(`${timestamp}.${decoder.decode(body)}`)

const decodeDelivery = Schema.decodeUnknownEffect(Schema.fromJsonString(ChatDelivery))

/** Verifies the signature over the raw bytes, then decodes them. An unset secret refuses every delivery. */
export const readDelivery = Hera.fn("Consumer.readDelivery")(function* (request: Request, secret: string | undefined) {
  const verify = HeraWebhook.verifyHmac({
    secret: secret ?? "",
    header: "x-chat-signature",
    prefix: "sha256=",
    timestamp: { header: "x-chat-timestamp", payload: signedPayload, toleranceMs: 300_000 },
  })
  const body = yield* verify(request)
  return yield* decodeDelivery(decoder.decode(body)).pipe(
    Effect.mapError(() => HeraError.badRequest("Unreadable chat delivery", { code: "invalid_body" })),
  )
})
