import * as Effect from "effect/Effect"
import { Hera } from "@sibylline-labs/hera"
import { consumeWakes } from "./consumer.ts"
import { SERVICE } from "./contract.ts"
import type { Env } from "./env.ts"
import { inboxClient, WakeInbox } from "./inbox.ts"
import { receiveDelivery } from "./webhook.ts"

/** The signed door. It differs from the router's in auth and principals, so it is declared apart. */
export const webhookDoor = Hera.defineEntrypoint({
  door: "webhook-executor",
  exposure: "webhook",
  auth: [{ kind: "webhook-hmac" }],
  principals: ["vendor"],
})

const health = Hera.publicRoute({
  method: "GET",
  path: "/healthz",
  service: SERVICE,
  handler: () => Effect.succeed({ status: "ok" }),
})

/** The routes over one request's bindings. */
const routes = (env: Env) =>
  Hera.router(
    [
      health,
      Hera.publicRoute({
        method: "POST",
        path: "/v1/webhooks/executor",
        service: SERVICE,
        handler: ({ request }) => receiveDelivery(request, env),
      }),
      Hera.publicRoute({
        method: "GET",
        path: "/v1/wakes",
        service: SERVICE,
        handler: () => inboxClient(env).list(),
      }),
    ],
    {
      door: Hera.defineEntrypoint({
        door: "api",
        exposure: "public",
        auth: [{ kind: "none", because: "a demo listing of content-free wake summaries" }],
        principals: ["anonymous"],
      }),
    },
  )

export { WakeInbox }

export default {
  fetch: (request, env) => routes(env)(request),
  queue: (batch, env, ctx) => consumeWakes(batch, env, ctx),
} satisfies ExportedHandler<Env>
