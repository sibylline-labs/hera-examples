import * as Effect from "effect/Effect"
import { getTenantStub, Hera, HeraError, type OrgId } from "@sibylline-labs/hera"
import { operator } from "./auth.ts"
import { consumer, feedbackOf, readDelivery } from "./consumer.ts"
import { PostureRequest, ProposalNotOpen, ProposalParams, ScopeParams, WorkFailed } from "./contract.ts"
import { SettingRequest } from "./controls.ts"
import type { Watcher } from "./watcher.ts"

export { Watcher } from "./watcher.ts"

export interface Env {
  readonly WATCHER: DurableObjectNamespace<Watcher>
  /** Signs the chat platform's deliveries. Unset: every delivery is refused with 401. */
  readonly WEBHOOK_SECRET?: string
  /** The operator's bearer. Unset: every operator route answers 503. */
  readonly ADMIN_TOKEN?: string
}

const SERVICE = "ambient-agent"

/** One call to an org's Watcher. A rejected call is a 503 the caller may retry. */
const onWatcher = <A>(env: Env, orgId: OrgId, call: (watcher: DurableObjectStub<Watcher>) => Promise<A>) =>
  Effect.tryPromise({
    try: () => call(getTenantStub(env.WATCHER, orgId)),
    catch: () => HeraError.serviceUnavailable("The watcher is unavailable", { code: "watcher_unavailable" }),
  })

const health = Hera.publicRoute({
  method: "GET",
  path: "/healthz",
  service: SERVICE,
  handler: () => Effect.succeed({ status: "ok" }),
})

/** Stage 1, the ingress: verify, normalise, stage. The answer never waits for a decision. */
const events = (env: Env) =>
  Hera.publicRoute({
    method: "POST",
    path: "/v1/events",
    service: SERVICE,
    status: 202,
    handler: ({ request }) =>
      Hera.fn("Events.receive")(function* () {
        const delivery = yield* readDelivery(request, env.WEBHOOK_SECRET)
        const event = yield* consumer.normalise(delivery)
        if (event === null) return { status: "ignored" }
        const status = yield* onWatcher(env, delivery.orgId, (watcher) => watcher.stage(event, feedbackOf(delivery)))
        return { status }
      })(),
  })

const report = (env: Env) =>
  Hera.authedRoute({
    method: "GET",
    path: "/v1/scopes/:scope",
    service: SERVICE,
    resolveAuth: operator(env.ADMIN_TOKEN),
    params: ScopeParams,
    handler: ({ params, orgId }) => onWatcher(env, orgId, (watcher) => watcher.report(params.scope)),
  })

const posture = (env: Env) =>
  Hera.authedRoute({
    method: "POST",
    path: "/v1/scopes/:scope/posture",
    service: SERVICE,
    resolveAuth: operator(env.ADMIN_TOKEN),
    params: ScopeParams,
    maxBodyBytes: 1024,
    body: PostureRequest,
    handler: ({ params, body, orgId }) => onWatcher(env, orgId, (watcher) => watcher.setPosture(params.scope, body)),
  })

const setting = (env: Env) =>
  Hera.authedRoute({
    method: "POST",
    path: "/v1/scopes/:scope/settings",
    service: SERVICE,
    resolveAuth: operator(env.ADMIN_TOKEN),
    params: ScopeParams,
    maxBodyBytes: 1024,
    body: SettingRequest,
    handler: ({ params, body, orgId }) => onWatcher(env, orgId, (watcher) => watcher.setSetting(params.scope, body)),
  })

const confirmProposal = (env: Env) =>
  Hera.authedRoute({
    method: "POST",
    path: "/v1/proposals/:ref/confirm",
    service: SERVICE,
    resolveAuth: operator(env.ADMIN_TOKEN),
    params: ProposalParams,
    handler: ({ params, orgId }) =>
      Hera.fn("Proposals.confirm")(function* () {
        const result = yield* onWatcher(env, orgId, async (watcher) => watcher.confirm(params.ref))
        if (result.status === "not_open") return yield* new ProposalNotOpen()
        if (result.status === "reopened") return yield* new WorkFailed()
        return { receipt: result.receipt }
      })(),
  })

const door = Hera.defineEntrypoint({
  door: "api",
  exposure: "public",
  auth: [{ kind: "webhook-hmac" }, { kind: "bearer" }],
  principals: ["vendor", "operator"],
})

/** Built per request from `env`, so a secret is read where it is checked and nothing outlives a request. */
export const routes = (env: Env) =>
  Hera.router([health, events(env), report(env), posture(env), setting(env), confirmProposal(env)], { door })

export default {
  fetch: (request, env) => routes(env)(request),
} satisfies ExportedHandler<Env>
