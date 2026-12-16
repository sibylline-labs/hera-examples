import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Effect from "effect/Effect"
import type { ReplayGuard } from "./src/replay-guard.ts"

/**
 * The deployer's settings, as plain vars with no default. One that is unset binds nothing, and the
 * Worker then answers 503 on every protected route while /healthz still serves.
 */
const SETTINGS = ["MANDATE_RP_ID", "MANDATE_WEBAUTHN_ORIGIN", "API_ORIGIN", "ORG_ID", "MANDATE_PASSKEYS"]
const settings: Record<string, string> = Object.fromEntries(
  SETTINGS.flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])),
)

export default Alchemy.Stack(
  "MandateEdgeAuth",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    const api = yield* Cloudflare.Worker("Api", {
      main: "./src/worker.ts",
      compatibility: { date: "2026-11-24", flags: ["nodejs_compat"] },
      env: {
        ...settings,
        REPLAY: Cloudflare.DurableObject<ReplayGuard>("REPLAY", { className: "ReplayGuard" }),
      },
    })
    return { url: api.url }
  }),
)
