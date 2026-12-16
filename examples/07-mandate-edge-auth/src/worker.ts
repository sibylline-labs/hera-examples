import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { Hera } from "@sibylline-labs/hera"
import type { Env } from "./config.ts"
import { DraftReport, ReportParams } from "./contract.ts"
import { mandateAuth } from "./mandate-auth.ts"
import { draftReport, readReport } from "./reports.ts"

export { ReplayGuard } from "./replay-guard.ts"

const SERVICE = "mandate-edge-auth"

/**
 * `bearer` is the closest kind the descriptor has: the caller presents its credential in request
 * headers and this Worker checks it. Unlike a bearer token, a captured one cannot be reused.
 */
const door = Hera.defineEntrypoint({
  door: "api",
  exposure: "public",
  auth: [
    { kind: "bearer", because: "a passkey-rooted mandate chain plus a per-request proof of possession" },
    { kind: "none", because: "GET /healthz only" },
  ],
  principals: ["user", "anonymous"],
})

const health = Hera.publicRoute({
  method: "GET",
  path: "/healthz",
  service: SERVICE,
  handler: () => Effect.succeed({ status: "ok" }),
})

/** Needs a leaf covering `mandate:http:request?methods=GET&target=url:<host>/v1/reports/<id>`. */
const getReport = (env: Env) =>
  Hera.authedRoute({
    method: "GET",
    path: "/v1/reports/{id}",
    service: SERVICE,
    resolveAuth: mandateAuth(env),
    params: ReportParams,
    handler: ({ params, actorId, scopes }) =>
      Effect.map(readReport(params.id), (report) => ({ report, actor: Option.getOrNull(actorId), scopes })),
  })

/** Needs a leaf covering `mandate:http:request?methods=POST&target=url:<host>/v1/reports`. */
const createReport = (env: Env) =>
  Hera.authedRoute({
    method: "POST",
    path: "/v1/reports",
    service: SERVICE,
    status: 201,
    resolveAuth: mandateAuth(env),
    maxBodyBytes: 4096,
    body: DraftReport,
    handler: ({ body, actorId, scopes }) =>
      Effect.map(draftReport(body), (report) => ({ report, actor: Option.getOrNull(actorId), scopes })),
  })

export const routes = (env: Env) => Hera.router([health, getReport(env), createReport(env)], { door })

export default {
  fetch: (request, env) => routes(env)(request),
} satisfies ExportedHandler<Env>
