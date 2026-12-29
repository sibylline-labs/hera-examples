import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { Hera, HeraConfig, HeraError } from "@sibylline-labs/hera"
import type { HeraAgentEgressConfig, HeraAgentTelemetryConfig } from "@sibylline-labs/hera/agent"
import type { NotesAgent } from "./agent.ts"

/** Everything but the namespace comes from the deployer, so every value may be absent. */
export interface Env {
  readonly AGENTS: DurableObjectNamespace<NotesAgent>
  readonly RUNS_API_KEY?: string
  readonly CF_ACCOUNT_ID?: string
  readonly AI_GATEWAY_ID?: string
  readonly GEMINI_API_KEY?: string
  readonly AI_GATEWAY_TOKEN?: string
  readonly LOGFIRE_BASE_URL?: string
  readonly LOGFIRE_WRITE_TOKEN?: string
  /** Bound by Alchemy to every Worker it deploys. */
  readonly ALCHEMY_STAGE?: string
}

const PathSegment = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]+$/u))

const EGRESS = [
  HeraConfig.secret("CF_ACCOUNT_ID", PathSegment),
  HeraConfig.secret("AI_GATEWAY_ID", PathSegment),
  HeraConfig.secret("GEMINI_API_KEY", Schema.NonEmptyString),
]

/** Refuses with a 503 naming the missing key, before a run the agent could never execute is stored. */
export const requireEgress = Hera.fn("Config.requireEgress")(function* (env: Env) {
  for (const reader of EGRESS) {
    yield* reader.effect({ ...env }).pipe(Effect.mapError(HeraError.fromConfigError))
  }
})

/** The agent's model route. Hera refuses an empty value with `agent_egress_unconfigured`. */
export const egressConfig = (env: Env): HeraAgentEgressConfig => ({
  accountId: env.CF_ACCOUNT_ID ?? "",
  gateway: env.AI_GATEWAY_ID ?? "",
  apiKey: Redacted.make(env.GEMINI_API_KEY ?? ""),
  gatewayToken: env.AI_GATEWAY_TOKEN === undefined ? undefined : Redacted.make(env.AI_GATEWAY_TOKEN),
})

/** Spans leave only when both the URL and the token are set. Message content never leaves. */
export const telemetryConfig = (env: Env): HeraAgentTelemetryConfig | undefined => {
  if (!env.LOGFIRE_BASE_URL || !env.LOGFIRE_WRITE_TOKEN) return undefined
  return {
    environment: env.ALCHEMY_STAGE ?? "unknown",
    sink: { baseUrl: env.LOGFIRE_BASE_URL, token: Redacted.make(env.LOGFIRE_WRITE_TOKEN) },
    contentExport: false,
  }
}
