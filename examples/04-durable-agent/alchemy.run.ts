import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { NotesAgent } from "./src/worker.ts"

/** Read from the deployer's environment. A name that is unset is not bound, and the Worker refuses what needs it. */
const FROM_DEPLOYER = [
  "RUNS_API_KEY",
  "CF_ACCOUNT_ID",
  "AI_GATEWAY_ID",
  "GEMINI_API_KEY",
  "AI_GATEWAY_TOKEN",
  "LOGFIRE_BASE_URL",
  "LOGFIRE_WRITE_TOKEN",
] as const

export default Alchemy.Stack(
  "DurableAgent",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    const env: Cloudflare.WorkerEnv = {}
    for (const name of FROM_DEPLOYER) {
      const value = yield* Config.option(Config.Redacted(name))
      if (Option.isSome(value)) env[name] = value.value
    }
    const api = yield* Cloudflare.Worker("Api", {
      main: "./src/worker.ts",
      compatibility: { date: "2026-11-24", flags: ["nodejs_compat"] },
      env: { ...env, AGENTS: Cloudflare.DurableObject<NotesAgent>("NotesAgent") },
    })
    return { url: api.url }
  }),
)
