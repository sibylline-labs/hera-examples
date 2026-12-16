import * as Effect from "effect/Effect"
import { HeraError } from "@sibylline-labs/hera"
import type { HeraClaimedProposal } from "@sibylline-labs/hera/ambient"
import { type Escalator, escalator } from "../src/pipeline.ts"
import { Watcher as BaseWatcher } from "../src/watcher.ts"

export { default } from "../src/worker.ts"

/** The shipped Watcher with a clock the test moves forward, and tiers it can slow down or fail. */
export class Watcher extends BaseWatcher {
  readonly clock: { aheadMs: number }
  readonly dispatched: HeraClaimedProposal[] = []
  failNextRespond = false
  failNextDispatch = false

  constructor(ctx: DurableObjectState, env: Record<string, unknown>) {
    const clock = { aheadMs: 0 }
    super(ctx, env, { now: () => Date.now() + clock.aheadMs })
    this.clock = clock
  }

  override readonly escalator: Escalator = {
    respond: (context, action) =>
      Effect.suspend(() => {
        if (!this.failNextRespond) return escalator.respond(context, action)
        this.failNextRespond = false
        return Effect.fail(HeraError.badGateway("The model is down"))
      }),
    dispatch: (claimed) =>
      Effect.suspend(() => {
        this.dispatched.push(claimed)
        if (!this.failNextDispatch) return escalator.dispatch(claimed)
        this.failNextDispatch = false
        return Effect.fail(HeraError.badGateway("The tracker is down"))
      }).pipe(Effect.delay("20 millis")),
  }
}
