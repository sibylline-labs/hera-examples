import * as Schema from "effect/Schema"
import { type ActorId, Hera, type HeraJobScheduler, type HeraRpcResult } from "@sibylline-labs/hera"
import type { ReplayStore } from "@sibylline-labs/mandate"

const ConsumeInput = Schema.Struct({ jti: Schema.NonEmptyString, expiresAt: Schema.Int })
const NextExpiry = Schema.Struct({ next: Schema.NullOr(Schema.Int) })

/**
 * The `jti` nonces one member's agents have spent. A Durable Object is a single instance worldwide
 * and runs one transaction at a time, so two copies of a request cannot both be first.
 */
export class ReplayGuard extends Hera.KeyedDurableObject.configure({
  service: "replay-guard",
  migrations: [
    {
      version: 1,
      name: "001_consumed",
      sql: [
        "CREATE TABLE consumed (jti TEXT PRIMARY KEY, expires_at INTEGER NOT NULL) WITHOUT ROWID",
        "CREATE INDEX consumed_expiry ON consumed (expires_at)",
      ],
    },
  ],
}) {
  static readonly jobs = {
    /** Drops nonces past their expiry, then sleeps until the next one is due. */
    sweep: (nowMs: number, self: ReplayGuard) =>
      self.db.transactSync(function* (tx) {
        yield* tx.exec("DELETE FROM consumed WHERE expires_at * 1000 <= ?", [nowMs])
        const [row] = yield* tx.query("SELECT MIN(expires_at) AS next FROM consumed", [], NextExpiry)
        return row === undefined || row.next === null ? null : row.next * 1000
      }),
  }
  declare readonly jobs: HeraJobScheduler<keyof typeof ReplayGuard.jobs>

  /** `true` the first time a `jti` is seen, `false` after that. `expiresAt` is in epoch seconds. */
  consume(input: typeof ConsumeInput.Type): Promise<HeraRpcResult<boolean>> {
    const { db, jobs } = this
    return Hera.rpcMethod({
      name: "consume",
      service: "replay-guard",
      input: ConsumeInput,
      handler: ({ jti, expiresAt }) =>
        db.transactSync(function* (tx) {
          const { rows } = yield* tx.exec(
            "INSERT INTO consumed (jti, expires_at) VALUES (?, ?) ON CONFLICT (jti) DO NOTHING RETURNING jti",
            [jti, expiresAt],
          )
          yield* jobs.ensure("sweep", expiresAt * 1000)
          return rows.length === 1
        }),
    })(input)
  }
}

/**
 * The verifier's `ReplayStore`, backed by the member's object. A failed call throws, and the caller
 * turns that into a 503: a request whose nonce could not be checked is never let through.
 */
export const replayStore = (namespace: DurableObjectNamespace<ReplayGuard>, member: ActorId): ReplayStore => ({
  consume: async (jti, expiresAt) => {
    const result = await namespace.getByName(member).consume({ jti, expiresAt })
    if (!result.ok) throw new Error("replay guard refused the call")
    return result.value
  },
})
