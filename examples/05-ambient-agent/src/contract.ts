import * as Schema from "effect/Schema"
import { HeraError, OrgId } from "@sibylline-labs/hera"

/** An id from the chat platform: a room, a thread, a message or an event. */
export const ChatId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_.:-]{1,128}$/u)).pipe(Schema.brand("ChatId"))
export type ChatId = typeof ChatId.Type

/** The text bound sits here, at the source: the burst window never truncates a payload. */
const MessagePosted = Schema.Struct({
  type: Schema.Literal("message"),
  author: ChatId,
  /** True for a bot's own post, which is not ambient input. */
  bot: Schema.Boolean,
  thread: Schema.optionalKey(ChatId),
  text: Schema.NonEmptyString.check(Schema.isMaxLength(4000)),
})

const ReactionAdded = Schema.Struct({
  type: Schema.Literal("reaction"),
  /** The post the reaction names: the `ref` the agent posted under. */
  ref: ChatId,
  emoji: Schema.String.check(Schema.isMaxLength(64)),
})

/** One signed delivery. `orgId` picks the tenant, so it is read only after the signature verifies. */
export const ChatDelivery = Schema.Struct({
  id: ChatId,
  orgId: OrgId,
  room: ChatId,
  /** People from outside the org in the room. Absent means the platform could not say. */
  guests: Schema.optionalKey(Schema.Int),
  event: Schema.Union([MessagePosted, ReactionAdded]),
})
export type ChatDelivery = typeof ChatDelivery.Type

/**
 * `autonomous_safe` is left out: every piece of work this agent can do waits for a confirmation, so
 * a posture that skips it would promise something the pipeline does not have.
 */
export const PostureRequest = Schema.Struct({ posture: Schema.Literals(["shadow", "propose"]) })
export type PostureRequest = typeof PostureRequest.Type

export const ScopeParams = Schema.Struct({ scope: ChatId })
export const ProposalParams = Schema.Struct({ ref: ChatId })

/** What the agent can do: answer in the room, or propose a ticket and file it once confirmed. */
export type Action = "reply" | "file_ticket"

export const AmbientCodes = HeraError.codes("ambient-agent", {
  proposal_not_open: { status: 409, publicMessage: "No open proposal has that ref" },
  work_failed: { status: 502, publicMessage: "The confirmed work failed; the proposal is open again" },
})

/** Another confirmation holds the proposal, or it is settled, expired or unknown. */
export class ProposalNotOpen extends AmbientCodes.define("ProposalNotOpen", { code: "proposal_not_open" }) {}

export class WorkFailed extends AmbientCodes.define("WorkFailed", { code: "work_failed" }) {}
