import * as Schema from "effect/Schema"
import { Hera, type HeraMigration } from "@sibylline-labs/hera"
import { type BusEnvelope, formatWakeSummary } from "@sibylline-labs/agent-bus/core"
import { dedupeKey, Envelope, NudgeState, SERVICE, Wake } from "./contract.ts"
import type { Env } from "./env.ts"

/** Older wakes are deleted, so this is also how far back a redelivery is recognised. */
const KEPT_WAKES = 10_000
const LISTED_WAKES = 50
const COLUMNS = "seq, delivery_id AS deliveryId, summary, nudge"

const MIGRATIONS: ReadonlyArray<HeraMigration> = [
  {
    version: 1,
    name: "create_wakes",
    sql: `CREATE TABLE wakes (
      seq INTEGER PRIMARY KEY,
      event_key TEXT NOT NULL UNIQUE,
      delivery_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      nudge TEXT NOT NULL DEFAULT 'none'
    )`,
  },
]

const Settlement = Schema.Struct({ seq: Schema.Int, nudge: NudgeState })

/**
 * The consumer's inbox. Queues deliver at least once; this object makes the effect once. Recording
 * the same event again returns the first row, and its `nudge` says whether the bus already has it.
 */
export class WakeInbox extends Hera.KeyedDurableObject.configure<Env>({ service: SERVICE, migrations: MIGRATIONS }) {
  record(envelope: BusEnvelope) {
    const db = this.db
    return Hera.rpcMethod({
      name: "record",
      service: SERVICE,
      input: Envelope,
      handler: Hera.fn("WakeInbox.record")(function* (event: BusEnvelope) {
        return yield* db.transactSync(function* (tx) {
          const key = dedupeKey(event)
          const [known] = yield* tx.query(`SELECT ${COLUMNS} FROM wakes WHERE event_key = ?`, [key], Wake)
          if (known !== undefined) return known
          const [last] = yield* tx.query("SELECT COALESCE(MAX(seq), 0) AS seq FROM wakes", [], Schema.Struct({ seq: Schema.Int }))
          const seq = (last?.seq ?? 0) + 1
          const wake: Wake = {
            seq,
            deliveryId: event.delivery_id,
            summary: formatWakeSummary(seq, event),
            nudge: "none",
          }
          yield* tx.exec("INSERT INTO wakes (seq, event_key, delivery_id, summary) VALUES (?, ?, ?, ?)", [
            seq,
            key,
            wake.deliveryId,
            wake.summary,
          ])
          yield* tx.exec("DELETE FROM wakes WHERE seq <= ?", [seq - KEPT_WAKES])
          return wake
        })
      }),
    })(envelope)
  }

  /** Records what the bus hop did, so a redelivery does not nudge again. */
  settleNudge(settlement: typeof Settlement.Type) {
    const db = this.db
    return Hera.rpcMethod({
      name: "settleNudge",
      service: SERVICE,
      input: Settlement,
      handler: Hera.fn("WakeInbox.settleNudge")(function* ({ seq, nudge }: typeof Settlement.Type) {
        yield* db.exec("UPDATE wakes SET nudge = ? WHERE seq = ?", [nudge, seq])
      }),
    })(settlement)
  }

  /** The newest wakes first. An inbox nothing was written to has no table and answers empty. */
  list() {
    const db = this.db
    return Hera.rpcMethod({
      name: "list",
      service: SERVICE,
      handler: Hera.fn("WakeInbox.list")(function* () {
        if (!db.isInitialized()) return { wakes: [] as ReadonlyArray<Wake> }
        return { wakes: yield* db.query(`SELECT ${COLUMNS} FROM wakes ORDER BY seq DESC LIMIT ?`, [LISTED_WAKES], Wake) }
      }),
    })()
  }
}

type InboxRpc = Pick<WakeInbox, "record" | "settleNudge" | "list">

/** The one inbox, as a client whose methods are Effects. A new stub per call: a thrown stub stays broken. */
export const inboxClient = (env: Env) =>
  Hera.rpcClient<InboxRpc>(() => env.WAKE_INBOX.getByName("wakes"), { service: "inbox" })
