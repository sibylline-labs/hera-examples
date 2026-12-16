import * as Effect from "effect/Effect"
import { getTenantStub, Hera, HeraError, HeraHttp, type OrgId } from "@sibylline-labs/hera"
import { authenticate } from "./auth.ts"
import { RunNotFound, RunParams, SubmitRun } from "./contract.ts"
import { type Env, requireEgress } from "./env.ts"

export { NotesAgent } from "./agent.ts"

const SERVICE = "durable-agent"

export const door = Hera.defineEntrypoint({
  door: "api",
  exposure: "public",
  auth: [{ kind: "bearer" }, { kind: "none", because: "GET /healthz reports only that the Worker is up" }],
  principals: ["service", "anonymous"],
})

const agentOf = (env: Env, orgId: OrgId) => getTenantStub(env.AGENTS, orgId, { useOrgPrefix: true })

/** A rejected object call is a 503. Its message stays in `cause` and never reaches the caller. */
const unreachable = (cause: unknown) => HeraError.serviceUnavailable("The agent is unavailable", { cause })

const health = Hera.publicRoute({
  method: "GET",
  path: "/healthz",
  service: SERVICE,
  handler: () => Effect.succeed({ status: "ok" }),
})

const submitRun = (env: Env) =>
  Hera.authedRoute({
    method: "POST",
    path: "/v1/runs",
    service: SERVICE,
    maxBodyBytes: 32_768,
    resolveAuth: (request, ctx) => authenticate(env, request, ctx),
    body: SubmitRun,
    handler: ({ body, orgId }) =>
      Hera.fn("Runs.submit")(function* () {
        yield* requireEgress(env)
        const receipt = yield* Effect.tryPromise({ try: () => agentOf(env, orgId).submit(body), catch: unreachable })
        return HeraHttp.raw({ operationId: receipt.operationId, accepted: receipt.accepted }, { status: 202 })
      })(),
  })

const readNotes = (env: Env) =>
  Hera.authedRoute({
    method: "GET",
    path: "/v1/runs/{operationId}/notes",
    service: SERVICE,
    resolveAuth: (request, ctx) => authenticate(env, request, ctx),
    params: RunParams,
    handler: ({ params, orgId }) =>
      Hera.fn("Runs.readNotes")(function* () {
        const run = yield* Effect.tryPromise({
          try: () => agentOf(env, orgId).readRun(params.operationId),
          catch: unreachable,
        })
        if (run === null) return yield* new RunNotFound({ operationId: params.operationId })
        return HeraHttp.raw(run)
      })(),
  })

/** Built per request because the routes close over `env`. */
const routes = (env: Env) => Hera.router([health, submitRun(env), readNotes(env)], { door })

export default {
  fetch: (request: Request, env: Env) => routes(env)(request),
} satisfies ExportedHandler<Env>
