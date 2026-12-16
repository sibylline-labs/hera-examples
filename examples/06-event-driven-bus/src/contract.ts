import * as Schema from "effect/Schema"
import { type BusEnvelope, decodeBusEnvelope } from "@sibylline-labs/agent-bus/core"

export const SERVICE = "wake-relay"

/**
 * A `bus-envelope@1`, checked by the bus's own strict decoder: an undeclared key at any depth fails,
 * so app payload data cannot ride along on the queue.
 */
export const Envelope = Schema.declare((value: unknown): value is BusEnvelope => decodeBusEnvelope(value).ok, {
  identifier: "BusEnvelope",
})

/** `none`: not sent to the bus. `sent`: the bus took it. `refused`: the text looked like a credential. */
export const NudgeState = Schema.Literals(["none", "sent", "refused"])
export type NudgeState = typeof NudgeState.Type

/** One recorded wake: what a sleeping agent reads to learn that something changed, never what it says. */
export const Wake = Schema.Struct({
  seq: Schema.Int,
  deliveryId: Schema.String,
  summary: Schema.String,
  nudge: NudgeState,
}).annotate({ identifier: "Wake" })
export type Wake = typeof Wake.Type

/** The key consumers dedupe on: the source's event id, or the delivery id when it sent none. */
export const dedupeKey = ({ delivery_id, facts }: BusEnvelope): string =>
  facts.event_id === undefined ? delivery_id : `event:${facts.app}:${facts.event_id}`
