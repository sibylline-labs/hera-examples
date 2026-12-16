import type { HeraQueueSendBinding } from "@sibylline-labs/hera"
import type { BusEnvelope } from "@sibylline-labs/agent-bus/core"
import type { WakeInbox } from "./inbox.ts"

/** What the stack binds. The three values below are optional: the code refuses or skips what needs them. */
export interface Env {
  readonly WAKE_EVENTS: HeraQueueSendBinding<BusEnvelope>
  readonly WAKE_INBOX: DurableObjectNamespace<WakeInbox>

  /**
   * The Standard Webhooks secret deliveries are signed with. Unset: every delivery is refused 401.
   *
   * @pragma:key
   *   type: secret
   *   owner: wake-relay
   *   required: false
   */
  readonly WEBHOOK_SECRET?: string

  /**
   * The bus's base URL. There is no default host: unless both bus values are set, nothing is sent.
   *
   * @pragma:key
   *   type: plain
   *   owner: wake-relay
   *   required: false
   */
  readonly BUS_URL?: string

  /**
   * The bearer token for the bus.
   *
   * @pragma:key
   *   type: secret
   *   owner: wake-relay
   *   required: false
   */
  readonly BUS_TOKEN?: string
}
