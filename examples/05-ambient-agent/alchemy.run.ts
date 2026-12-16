import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { Watcher } from "./src/watcher.ts"

/** Binds a secret only when the deployer's environment holds it; the Worker refuses without it. */
const secret = (name: string) =>
  Effect.map(Config.option(Config.Redacted(name)), (value) => (Option.isSome(value) ? { [name]: value.value } : {}))

export default Alchemy.Stack(
  "AmbientAgent",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* () {
    const api = yield* Cloudflare.Worker("Api", {
      main: "./src/worker.ts",
      compatibility: { date: "2026-11-24", flags: ["nodejs_compat"] },
      env: {
        WATCHER: Cloudflare.DurableObject<Watcher>("WATCHER", { className: "Watcher" }),
        ...(yield* secret("WEBHOOK_SECRET")),
        ...(yield* secret("ADMIN_TOKEN")),
      },
    })
    return { url: api.url }
  }),
)
