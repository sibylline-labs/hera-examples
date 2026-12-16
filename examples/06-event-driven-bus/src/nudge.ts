import * as Effect from "effect/Effect"
import { Hera, HeraError } from "@sibylline-labs/hera"
import { AgentBusClient, type BusChannelMessage, refuseSecretPrefixes } from "@sibylline-labs/agent-bus/core"
import { type NudgeState, SERVICE, type Wake } from "./contract.ts"
import type { Env } from "./env.ts"

/** Who is woken: every agent session subscribed to this lane. */
const NUDGE_TO = "lane:wakes"
const PUBLISH_TIMEOUT_MS = 10_000

const unavailable = (cause?: unknown) =>
  HeraError.serviceUnavailable("Bus unavailable", { fields: { retryable: true }, cause })

/**
 * Publishes one `agent.nudge` for a recorded wake. With either bus value unset it sends nothing. The
 * wake's delivery id is the publish id, so a retry after a lost reply repeats the id, not a new one.
 */
export const nudge = Hera.fn("Bus.nudge")(function* (env: Env, wake: Wake) {
  const { BUS_URL: url, BUS_TOKEN: token } = env
  if (!url || !token) return "none" satisfies NudgeState

  // Checked here too, because the client throws: a retry would never get past it.
  if (!refuseSecretPrefixes(wake.summary).ok) return "refused" satisfies NudgeState

  const message: BusChannelMessage = {
    channel: "bus-channel@1",
    kind: "agent.nudge",
    to: NUDGE_TO,
    delivery: "queue",
    body: wake.summary,
    reply_to: null,
  }
  const reply = yield* Effect.tryPromise({
    try: () =>
      new AgentBusClient({
        url,
        token,
        machine: SERVICE,
        fetchImpl: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(PUBLISH_TIMEOUT_MS) }),
      }).publishChannelHttp({ id: wake.deliveryId, message }),
    catch: unavailable,
  })
  if (reply.status < 200 || reply.status > 299) return yield* unavailable()
  return "sent" satisfies NudgeState
})
