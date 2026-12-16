import type { OutboxQueueBinding } from "@sibylline-labs/hera"
import type { OrderLedger } from "./ledger.ts"

/** The Worker's bindings, as alchemy.run.ts declares them. No secret is needed. */
export interface Env {
  readonly LEDGER: DurableObjectNamespace<OrderLedger>
  /** `HeraOutbox.queueSink` sends here by default. */
  readonly EVENTS: OutboxQueueBinding
}
