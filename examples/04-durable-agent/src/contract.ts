import * as Schema from "effect/Schema"
import { HeraError, HeraSchema } from "@sibylline-labs/hera"

/** The caller's idempotency key for one run. Submitting it twice starts one run. */
export const OperationId = HeraSchema.brandedId("OperationId", /^[A-Za-z0-9_-]{1,64}$/, {
  description: "1 to 64 letters, digits, dashes or underscores",
})
export type OperationId = typeof OperationId.Type

export const SubmitRun = Schema.Struct({
  operationId: OperationId,
  prompt: Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(4000)),
}).annotate({ identifier: "SubmitRun" })

export const RunParams = Schema.Struct({ operationId: OperationId })

export interface Note {
  readonly kind: "note" | "follow_up"
  readonly topic: string
  readonly text: string
}

/** `unanswered` covers a run that failed or was cancelled. */
export type RunStatus = "running" | "done" | "unanswered"

export interface RunView {
  readonly operationId: string
  readonly status: RunStatus
  readonly notes: ReadonlyArray<Note>
}

/** The failure codes this service owns, each at its status. */
export const AgentCodes = HeraError.codes("durable-agent", {
  run_not_found: { status: 404, publicMessage: "No run has that operation id" },
})

export class RunNotFound extends AgentCodes.define("RunNotFound", {
  code: "run_not_found",
  fields: { operationId: Schema.String },
}) {}
