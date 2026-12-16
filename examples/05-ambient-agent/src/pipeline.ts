import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Hera, type HeraError } from "@sibylline-labs/hera"
import type {
  AmbientContextualiser,
  AmbientDecider,
  AmbientEscalator,
  HeraAmbientPolicy,
  HeraAmbientTrust,
  HeraClaimedBurst,
  HeraClaimedProposal,
} from "@sibylline-labs/hera/ambient"
import { StagedMessage } from "./consumer.ts"
import type { Action } from "./contract.ts"

const decodeStaged = Schema.decodeUnknownOption(Schema.fromJsonString(StagedMessage))

/** A burst's messages. One that does not decode counts as an outsider's, with nothing to read. */
export const stagedMessages = (burst: HeraClaimedBurst): ReadonlyArray<StagedMessage> =>
  burst.messages.map(({ payload }) =>
    Option.getOrElse(decodeStaged(payload), (): StagedMessage => ({ author: "unknown", text: "", trust: "external" })),
  )

/** All a decider, or a model behind the responder, may see of a burst. */
export interface Context {
  /** The settings block that opens a model turn. */
  readonly settings: string
  readonly transcript: string
  readonly notes: ReadonlyArray<string>
}

/** What the team wrote down for itself. A real agent looks these up for the burst at hand. */
const TEAM_NOTES: ReadonlyArray<string> = ["Flaky tests go to the build channel's on-call."]

/**
 * Stage 2. Privacy is decided here, before any model could run: outside the org's own rooms the
 * context holds no team notes and no author ids, so no prompt has to be trusted to keep them back.
 */
export const contextualiserFor = (settings: string): AmbientContextualiser<Context> => ({
  contextualise: Hera.fn("Contextualiser.contextualise")(function* (burst: HeraClaimedBurst, trust: HeraAmbientTrust) {
    const internal = trust === "internal"
    const lines = stagedMessages(burst).map(({ author, text }) => `${internal ? author : "someone"}: ${text}`)
    return { settings, transcript: lines.join("\n"), notes: internal ? TEAM_NOTES : [] }
  }),
})

type Signals = ReadonlyArray<readonly [pattern: RegExp, weight: number]>

const WORK_SIGNALS: Signals = [
  [/\bflaky\b/i, 0.6],
  [/\b(?:ticket|issue)\b/i, 0.6],
  [/\b(?:broken|failing|regression)\b/i, 0.5],
]
const REPLY_SIGNALS: Signals = [
  [/\?/, 0.5],
  [/\b(?:anyone know|how do (?:we|i)|where is)\b/i, 0.7],
]

/** Independent signals add up towards 1 and never reach it. */
const score = (text: string, signals: Signals) =>
  1 - signals.reduce((rest, [pattern, weight]) => (pattern.test(text) ? rest * (1 - weight) : rest), 1)

/**
 * Stage 3, tier 0: the gate every burst passes, so it must cost next to nothing. This one matches
 * words and calls no model. Put a small classifier behind the same two scores when words stop being
 * enough; the floors it is compared with, and what `shadow` does, stay the same.
 */
export const decider: AmbientDecider<Context, Action> = {
  decide: Hera.fn("Decider.decide")(function* (context: Context, policy: HeraAmbientPolicy) {
    const action: Action | null =
      score(context.transcript, WORK_SIGNALS) >= policy.workFloor
        ? "file_ticket"
        : score(context.transcript, REPLY_SIGNALS) >= policy.replyFloor
          ? "reply"
          : null
    return action === null || policy.posture === "shadow" ? { tier: 0, wouldHave: action } : { tier: 1, action }
  }),
}

export type Escalator = AmbientEscalator<Context, Action, string, HeraError>

/**
 * Stage 4. `respond` is tier 1: it words a reply or a proposal and changes nothing. A model turn goes
 * here, opened by `context.settings`. `dispatch` is tier 2: the work itself, which takes a claimed
 * proposal and so cannot start without a confirmation. Both may fail with a `HeraError`.
 */
export const escalator: Escalator = {
  respond: Hera.fn("Escalator.respond")(function* (context: Context, action: Action) {
    const note = context.notes[0] ?? ""
    return action === "reply" ? `From the team notes: ${note}` : `Shall I file a ticket for this? ${note}`
  }),
  /** The claim's `id` is the idempotency key: a run confirmed twice files the same ticket. */
  dispatch: Hera.fn("Escalator.dispatch")(function* (claimed: HeraClaimedProposal) {
    return { receipt: `ticket-${claimed.id}` }
  }),
}
