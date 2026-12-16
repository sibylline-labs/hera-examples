import { type HeraMigration, SyncTx } from "@sibylline-labs/hera"
import type { HeraAmbientTrust, HeraAmbientTx } from "@sibylline-labs/hera/ambient"
import type { Action } from "./contract.ts"

/** How one judged burst ended. `shadowed` names what the room would have got at a higher posture. */
export type Outcome = "silent" | "shadowed" | "posted" | "refused_trust" | "refused_posture" | "refused_budget"

export interface Decision {
  readonly scope: string
  readonly outcome: Outcome
  readonly action: Action | null
  readonly messages: number
}

/** A post in the room. This table stands in for the chat platform's "send message" call. */
export interface Post {
  readonly ref: string
  readonly scope: string
  readonly action: Action
  readonly text: string
}

const RETENTION_MS = 30 * 86_400_000

/** The agent's own tables. Neither holds what people wrote: that lives in the burst until it is judged. */
export const journalMigration = (version: number): HeraMigration => ({
  version,
  name: "ambient_journal",
  sql: [
    "CREATE TABLE journal_rooms (scope TEXT PRIMARY KEY, trust TEXT NOT NULL)",
    `CREATE TABLE journal_decisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, outcome TEXT NOT NULL,
      action TEXT, messages INTEGER NOT NULL, at INTEGER NOT NULL
    )`,
    `CREATE TABLE journal_posts (
      ref TEXT PRIMARY KEY, scope TEXT NOT NULL, action TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL
    )`,
  ],
})

/** Keeps the consumer's latest reading of a room, for the calls that arrive without a delivery. */
export const recordTrust = (tx: HeraAmbientTx, scope: string, trust: HeraAmbientTrust) =>
  tx.exec(
    "INSERT INTO journal_rooms (scope, trust) VALUES (?, ?) ON CONFLICT (scope) DO UPDATE SET trust = excluded.trust",
    [scope, trust],
  )

/** The room's latest trust; a room never heard from is `external`. */
export const readTrust = (tx: HeraAmbientTx, scope: string) =>
  SyncTx.map(
    tx.query<{ readonly trust: string }>("SELECT trust FROM journal_rooms WHERE scope = ?", [scope]),
    (rows): HeraAmbientTrust => (rows[0]?.trust === "internal" ? "internal" : "external"),
  )

/** Records a decision, and forgets decisions and posts older than the retention period. */
export const recordDecision = (tx: HeraAmbientTx, { scope, outcome, action, messages }: Decision, now: number) =>
  SyncTx.gen(function* () {
    yield* tx.exec("DELETE FROM journal_decisions WHERE at <= ?", [now - RETENTION_MS])
    yield* tx.exec("DELETE FROM journal_posts WHERE at <= ?", [now - RETENTION_MS])
    yield* tx.exec("INSERT INTO journal_decisions (scope, outcome, action, messages, at) VALUES (?, ?, ?, ?, ?)", [
      scope,
      outcome,
      action,
      messages,
      now,
    ])
  })

export const recordPost = (tx: HeraAmbientTx, { ref, scope, action, text }: Post, now: number) =>
  tx.exec("INSERT INTO journal_posts (ref, scope, action, text, at) VALUES (?, ?, ?, ?, ?)", [ref, scope, action, text, now])

/** The room a post went to, or `undefined` when nothing was posted as `ref`. */
export const readPostScope = (tx: HeraAmbientTx, ref: string) =>
  SyncTx.map(
    tx.query<{ readonly scope: string }>("SELECT scope FROM journal_posts WHERE ref = ?", [ref]),
    (rows) => rows[0]?.scope,
  )

/** A room's decisions and posts, oldest first. */
export const readJournal = (tx: HeraAmbientTx, scope: string) =>
  SyncTx.gen(function* () {
    const decisions = yield* tx.query<Decision>(
      "SELECT scope, outcome, action, messages FROM journal_decisions WHERE scope = ? ORDER BY id",
      [scope],
    )
    const posts = yield* tx.query<Post>(
      "SELECT ref, scope, action, text FROM journal_posts WHERE scope = ? ORDER BY at, rowid",
      [scope],
    )
    return { decisions, posts }
  })
