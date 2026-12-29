import { Hera, type HeraAgentReceipt, type HeraAgentSubmit } from "@sibylline-labs/hera/agent"
import type { Note, OperationId, RunStatus, RunView } from "./contract.ts"
import { egressConfig, type Env, telemetryConfig } from "./env.ts"
import { MIGRATIONS, notesTools } from "./tools.ts"

const AGENT = "notes"

interface OpenRun extends Record<string, SqlStorageValue> {
  readonly operation_id: string
  readonly session: string
  readonly started_at_ms: number
}

/**
 * One object per org. The base class stores the submission, the transcript and the alarm, so a run
 * survives an eviction. This class adds what the runs produced (`notes`) and how each one ended.
 */
export class NotesAgent extends Hera.agent<Env>({
  service: "durable-agent",
  agent: AGENT,
  instructions:
    "You turn a message into notes. Save each fact with save_note. Flag each open question with flag_follow_up. Then answer with one short sentence.",
  tools: notesTools,
  // A tier and an effort, never a model id: Hera maps the tier to a model.
  model: { tier: "flash", effort: "low" },
  fallback: { tier: "general", effort: "low" },
  egress: egressConfig,
  telemetry: telemetryConfig,
  durableObject: { migrations: MIGRATIONS },
}) {
  readonly #watched = new Set<string>()

  /** Resolves once the input is stored, before the model runs. A resubmit answers `accepted: false`. */
  override async submit(input: HeraAgentSubmit): Promise<HeraAgentReceipt> {
    const receipt = await super.submit(input)
    // Also on a resubmit: it repairs the row if the object died between the two writes.
    await this.runWithTenantCtx(
      this.db.exec("INSERT OR IGNORE INTO runs (operation_id, session, started_at_ms) VALUES (?, ?, ?)", [
        receipt.operationId,
        receipt.session,
        Date.now(),
      ]),
    )
    this.#watchOpenRuns()
    return receipt
  }

  /** After an eviction the alarm is what wakes the object, so the open runs are picked up again here. */
  override async alarm(): Promise<void> {
    this.#watchOpenRuns()
    await super.alarm()
  }

  /** What one run wrote, or `null` for an operation id this object never accepted. Writes nothing. */
  readRun(operationId: OperationId): RunView | null {
    if (!this.isInitialized()) return null
    const { sql } = this.ctx.storage
    const run = sql.exec<{ status: RunStatus }>("SELECT status FROM runs WHERE operation_id = ?", operationId).toArray()[0]
    if (run === undefined) return null
    const notes = sql
      .exec("SELECT kind, topic, text FROM notes WHERE operation_id = ? ORDER BY rowid", operationId)
      .toArray() as unknown as ReadonlyArray<Note>
    return { operationId, status: run.status, notes }
  }

  #watchOpenRuns(): void {
    if (!this.isInitialized()) return
    const open = this.ctx.storage.sql.exec<OpenRun>("SELECT * FROM runs WHERE status = 'running'").toArray()
    for (const run of open) {
      if (this.#watched.has(run.operation_id)) continue
      this.#watched.add(run.operation_id)
      this.ctx.waitUntil(this.#settle(run).finally(() => this.#watched.delete(run.operation_id)))
    }
  }

  /** Waits for the run to end, then stores its status and emits its `invoke_agent` span, once. */
  async #settle(run: OpenRun): Promise<void> {
    const { operation_id: operationId, session } = run
    const result = await (await this.pi()).wait(operationId, { session })
    const closed = this.ctx.storage.sql.exec(
      "UPDATE runs SET status = ? WHERE operation_id = ? AND status = 'running' RETURNING operation_id",
      result.status,
      operationId,
    )
    if (closed.toArray().length === 0) return
    const usage = this.agentMeter.rows().filter((row) => row.operationId === operationId)
    this.agentTelemetry?.invokeAgent({
      agent: AGENT,
      conversationId: session,
      provider: "google",
      // The model that answered, which is the fallback's when the primary failed.
      model: usage.at(-1)?.model ?? "unmetered",
      usage: {
        inputTokens: usage.reduce((sum, row) => sum + row.inputTokens, 0),
        outputTokens: usage.reduce((sum, row) => sum + row.candidatesTokens + row.thoughtsTokens, 0),
      },
      startMs: run.started_at_ms,
      endMs: Date.now(),
      parent: this.runTraceCarrier(session),
      ...(result.status === "done" ? {} : { error: { name: "RunUnanswered", message: result.reason ?? "" } }),
    })
  }
}
