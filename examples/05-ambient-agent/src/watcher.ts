import { Hera, type HeraJobRegistry, type HeraJobScheduler } from "@sibylline-labs/hera"
import type { AmbientEvent } from "@sibylline-labs/hera/ambient"
import type { PostFeedback } from "./consumer.ts"
import type { PostureRequest } from "./contract.ts"
import { PERMIT, type SettingRequest, SETTINGS, WINDOW } from "./controls.ts"
import { journalMigration, readJournal, readTrust, recordTrust } from "./journal.ts"
import { type Escalator, escalator } from "./pipeline.ts"
import { confirm, flush, type JobName } from "./tiers.ts"

/** Who an operator's change is recorded under: the route's bearer proves the role, not a person. */
const OPERATOR = "operator"

/**
 * One org's ambient agent: every room it watches, over the object's own SQLite.
 *
 * Invariants:
 *  - An event is staged once, and the job that judges it is armed in the same transaction.
 *  - A room posts only while it is internal, at `propose` or above, and inside its daily budget.
 *  - What people wrote is deleted once judged; a proposal's payload once settled or expired.
 */
export class Watcher extends Hera.TenantDurableObject.configure({
  service: "ambient-agent",
  migrations: [WINDOW.migration(1), PERMIT.migration(2), SETTINGS.migration(3), journalMigration(4)],
}) {
  static readonly jobs = {
    flush: (now: number, self: Watcher) => flush(self, now),
    expire: (now: number, self: Watcher) =>
      self.db.transactSync(function* (tx) {
        yield* PERMIT.expire(tx, now)
        return yield* PERMIT.nextExpiryAt(tx)
      }),
  } satisfies HeraJobRegistry<Watcher> & Record<JobName, unknown>
  declare readonly jobs: HeraJobScheduler<JobName>

  /** Tiers 1 and 2. A field, so a subclass can put a model or a real tracker here. */
  readonly escalator: Escalator = escalator

  /** One delivered event: deduped, staged and its flush armed, in one transaction. */
  stage(event: AmbientEvent, reaction: PostFeedback | null) {
    const { jobs } = this
    const now = this.now()
    return this.runWithTenantCtx(
      this.db.transactSync(function* (tx) {
        const staged = yield* WINDOW.stage(tx, event, now)
        if (staged.status === "duplicate") return staged.status
        yield* recordTrust(tx, event.scope, event.trust)
        if (staged.status === "buffered") {
          yield* jobs.schedule("flush", staged.flushAt)
        } else if (reaction !== null && event.trust === "internal") {
          // A guest's reaction does not tune the agent.
          yield* PERMIT.recordFeedback(tx, { scope: event.scope, ref: reaction.ref }, reaction.feedback, now)
        }
        return staged.status
      }),
    )
  }

  setPosture(scope: string, { posture }: PostureRequest) {
    const now = this.now()
    return this.runWithTenantCtx(
      this.db.transactSync(function* (tx) {
        yield* PERMIT.setPosture(tx, { scope, posture, actor: OPERATOR }, now)
        return yield* PERMIT.policy(tx, { scope, trust: yield* readTrust(tx, scope) }, now)
      }),
    )
  }

  /** Answers the value now in force, which an external room's ceiling may hold below the one asked for. */
  setSetting(scope: string, { key, value }: SettingRequest) {
    const now = this.now()
    return this.runWithTenantCtx(
      this.db.transactSync(function* (tx) {
        const target = { scope, trust: yield* readTrust(tx, scope) }
        return { key, value: yield* SETTINGS.set(tx, target, { key, value, actor: OPERATOR }, now) }
      }),
    )
  }

  confirm(ref: string) {
    return this.runWithTenantCtx(confirm(this, ref, this.now()))
  }

  /** A room's policy, prompt block, decisions and posts: what `shadow` would have done, above all. */
  report(scope: string) {
    const now = this.now()
    return this.runWithTenantCtx(
      this.db.transactSync(function* (tx) {
        const target = { scope, trust: yield* readTrust(tx, scope) }
        const policy = yield* PERMIT.policy(tx, target, now)
        const settings = SETTINGS.formatPromptBlock(yield* SETTINGS.getAll(tx, target))
        return { policy, settings, ...(yield* readJournal(tx, scope)) }
      }),
    )
  }
}
