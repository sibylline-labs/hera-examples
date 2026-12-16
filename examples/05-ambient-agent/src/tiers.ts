import * as Effect from "effect/Effect"
import { Hera, type HeraJobScheduler, type HeraLogger, type HeraSqlClient } from "@sibylline-labs/hera"
import type { HeraClaimedBurst } from "@sibylline-labs/hera/ambient"
import type { Action } from "./contract.ts"
import { PERMIT, SETTINGS, WINDOW } from "./controls.ts"
import { readPostScope, readTrust, recordDecision, recordPost } from "./journal.ts"
import { type Context, contextualiserFor, decider, type Escalator, stagedMessages } from "./pipeline.ts"

/** The Watcher's timed jobs: judge what is due, and delete proposals nobody confirmed. */
export type JobName = "flush" | "expire"

/** What the tiers need of the object that runs them. */
export interface TierHost {
  readonly db: HeraSqlClient
  readonly jobs: HeraJobScheduler<JobName>
  readonly logger: HeraLogger
  readonly escalator: Escalator
}

/** The `flush` job: one due burst per pass, claimed, judged outside any transaction, then settled. */
export const flush = Hera.fn("Watcher.flush")(function* (self: TierHost, now: number) {
  const { burst, purged } = yield* self.db.transactSync((tx) => WINDOW.claimDue(tx, now))
  if (purged > 0) yield* self.logger.warn("watcher.burst_purged", { purged })
  if (burst !== null) yield* judge(self, burst, now)
  return yield* WINDOW.nextFlushAt(self.db)
})

/** Tier 0. A burst is internal only if every message in it was, and its room still is. */
const judge = Hera.fn("Watcher.judge")(function* (self: TierHost, burst: HeraClaimedBurst, now: number) {
  const { scope } = burst
  const messages = burst.messages.length
  const allInternal = stagedMessages(burst).every((message) => message.trust === "internal")
  const { trust, policy, settings } = yield* self.db.transactSync(function* (tx) {
    const trust = allInternal ? yield* readTrust(tx, scope) : "external"
    const policy = yield* PERMIT.policy(tx, { scope, trust }, now)
    return { trust, policy, settings: SETTINGS.formatPromptBlock(yield* SETTINGS.getAll(tx, { scope, trust })) }
  })
  const context = yield* contextualiserFor(settings).contextualise(burst, trust)
  const decision = yield* decider.decide(context, policy)
  if (decision.tier !== 0) return yield* speak(self, burst, context, decision.action, now)

  const action = decision.wouldHave
  yield* self.db.transactSync(function* (tx) {
    if (!(yield* WINDOW.settle(tx, burst))) return
    yield* recordDecision(tx, { scope, outcome: action === null ? "silent" : "shadowed", action, messages }, now)
  })
})

/**
 * Tier 1: reserve, word it, post. Only an internal burst gets here, since any other reads `shadow`.
 * `reserve` reads the posture and the budget again, so a mute that lands after the decision still wins.
 */
const speak = Hera.fn("Watcher.speak")(function* (
  self: TierHost,
  burst: HeraClaimedBurst,
  context: Context,
  action: Action,
  now: number,
) {
  const { db, jobs } = self
  const { scope, thread } = burst
  const messages = burst.messages.length
  const reserved = yield* db.transactSync(function* (tx) {
    const post = { scope, thread, trust: yield* readTrust(tx, scope) }
    const answer = yield* PERMIT.reserve(
      tx,
      action === "reply"
        ? { ...post, kind: "uninvited" }
        : { ...post, kind: "proposal", workKind: action, payload: context.transcript },
      now,
    )
    if (answer.granted) {
      const expiresAt = yield* PERMIT.nextExpiryAt(tx)
      if (expiresAt !== null) yield* jobs.schedule("expire", expiresAt)
    } else if (yield* WINDOW.settle(tx, burst)) {
      yield* recordDecision(tx, { scope, outcome: `refused_${answer.reason}`, action, messages }, now)
    }
    return answer
  })
  if (!reserved.granted) return

  const release = db.transactSync((tx) => PERMIT.release(tx, reserved.id))
  const text = yield* self.escalator.respond(context, action).pipe(Effect.tapError(() => release))

  // The post is a row here, so it commits with the rest. A chat API call goes before this
  // transaction, releases the reservation when it fails, and gives its message id as `ref`.
  const ref = `post_${reserved.id}`
  const posted = yield* db.transactSync(function* (tx) {
    // `false`: the lease lapsed and another attempt owns the burst, so this one's words are dropped.
    if (!(yield* WINDOW.settle(tx, burst))) return false
    yield* recordPost(tx, { ref, scope, action, text }, now)
    yield* PERMIT.markPosted(tx, reserved.id, ref)
    yield* recordDecision(tx, { scope, outcome: "posted", action, messages }, now)
    return true
  })
  if (!posted) yield* release
})

export type Confirmation =
  | { readonly status: "settled"; readonly receipt: string }
  /** The work failed. The proposal can be confirmed again. */
  | { readonly status: "reopened" }
  | { readonly status: "not_open" }

/** Tier 2: of any number of confirmations of `ref`, one claims the proposal and runs its work. */
export const confirm = Hera.fn("Watcher.confirm")(function* (self: TierHost, ref: string, now: number) {
  const claim = yield* self.db.transactSync(function* (tx) {
    const scope = yield* readPostScope(tx, ref)
    if (scope === undefined) return null
    return yield* PERMIT.claimProposal(tx, { scope, trust: yield* readTrust(tx, scope), ref }, now)
  })
  const notOpen: Confirmation = { status: "not_open" }
  if (claim === null) return notOpen

  const ran = yield* Effect.result(self.escalator.dispatch(claim))
  const outcome = ran._tag === "Success" ? ran.success : null
  // A receipt deletes the payload; `null` opens the proposal again.
  const ours = yield* self.db.transactSync((tx) => PERMIT.settleProposal(tx, claim, outcome))
  // `false`: the lease lapsed and another confirmation took over, so the answer is its to give.
  if (!ours) return notOpen
  const answer: Confirmation = outcome === null ? { status: "reopened" } : { status: "settled", receipt: outcome.receipt }
  return answer
})
