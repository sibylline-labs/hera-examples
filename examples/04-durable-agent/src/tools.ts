import * as Schema from "effect/Schema"
import type { HeraMigration } from "@sibylline-labs/hera"
import { Hera, type HeraAgentHost, type HeraAgentToolContext } from "@sibylline-labs/hera/agent"
import type { Note } from "./contract.ts"

/** Applied on the object's first write; an object nobody wrote to stays empty. */
export const MIGRATIONS: ReadonlyArray<HeraMigration> = [
  {
    version: 1,
    name: "create_runs_and_notes",
    sql: `
      CREATE TABLE runs (
        operation_id TEXT PRIMARY KEY,
        session TEXT NOT NULL,
        started_at_ms INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'running'
      );
      CREATE TABLE notes (
        call_id TEXT PRIMARY KEY,
        operation_id TEXT,
        kind TEXT NOT NULL,
        topic TEXT NOT NULL,
        text TEXT NOT NULL
      );
    `,
  },
]

/**
 * The one write both tools share. A call interrupted by an eviction runs again with the same
 * `callId`, so the primary key turns the second write into a no-op.
 */
const record = Hera.fn("Notes.record")(function* <Env>(host: HeraAgentHost<Env>, note: Note, call: HeraAgentToolContext) {
  yield* host.db.exec("INSERT OR IGNORE INTO notes (call_id, operation_id, kind, topic, text) VALUES (?, ?, ?, ?, ?)", [
    call.callId,
    call.operationId ?? null,
    note.kind,
    note.topic,
    note.text,
  ])
  return "recorded"
})

const Topic = Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(80))
const Text = Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(1000))

/** Arguments that fail `input` go back to the model as an error; `execute` never sees them. */
export const notesTools = <Env>(host: HeraAgentHost<Env>) => [
  Hera.agentTool({
    name: "save_note",
    description: "Save one fact from the user's message under a short topic.",
    input: Schema.Struct({ topic: Topic, text: Text }),
    execute: ({ topic, text }, call) => record(host, { kind: "note", topic, text }, call),
  }),
  Hera.agentTool({
    name: "flag_follow_up",
    description: "Flag a question a person has to answer, with the reason it is open.",
    input: Schema.Struct({ topic: Topic, reason: Text }),
    execute: ({ topic, reason }, call) => record(host, { kind: "follow_up", topic, text: reason }, call),
  }),
]
