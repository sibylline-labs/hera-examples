import type { HeraMigration } from "@sibylline-labs/hera"

/**
 * Applied in order, each once per object, and recorded in the object's own storage. An object that
 * already holds data is brought up to date when it wakes, before it serves a request. A new object
 * gets every step with its first write.
 *
 * Never edit a step that has shipped: add the next one.
 */
export const MIGRATIONS: ReadonlyArray<HeraMigration> = [
  {
    version: 1,
    name: "001_create_orders",
    sql: "CREATE TABLE orders (id TEXT PRIMARY KEY, amount_cents INTEGER NOT NULL)",
  },
  {
    version: 2,
    name: "002_add_confirmed_event_id",
    // Nullable, so rows written under version 1 stay valid: they read as not yet confirmed.
    sql: "ALTER TABLE orders ADD COLUMN confirmed_event_id TEXT",
  },
]
