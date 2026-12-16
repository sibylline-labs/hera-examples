import * as Effect from "effect/Effect"
import { Hera } from "@sibylline-labs/hera"
import { confirmOrders } from "./consumer.ts"
import { SERVICE } from "./contract.ts"
import type { Env } from "./env.ts"

// The runtime finds both classes by their export name.
export { OrderLedger } from "./ledger.ts"
export { OrdersRpc } from "./rpc.ts"

const health = Hera.publicRoute({
  method: "GET",
  path: "/healthz",
  service: SERVICE,
  handler: () => Effect.succeed({ status: "ok" }),
})

/** The only public surface. Orders are reached through the `OrdersRpc` binding. */
const routes = Hera.router([health], {
  door: Hera.defineEntrypoint({
    door: "health",
    exposure: "public",
    auth: [{ kind: "none", because: "a liveness probe that reads no data" }],
    principals: ["anonymous"],
  }),
})

export default {
  fetch: (request: Request) => routes(request),
  queue: (batch: MessageBatch<unknown>, env: Env, ctx: ExecutionContext) => confirmOrders(batch, env, ctx),
} satisfies ExportedHandler<Env>
