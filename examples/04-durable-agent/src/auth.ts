import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Hera, HeraConfig, HeraError, OrgId, type HeraCtxShape, type HeraTenantCtxShape } from "@sibylline-labs/hera"
import type { Env } from "./env.ts"

/** The one org this example serves. A real service looks the org up from the verified credential. */
export const DEMO_ORG = OrgId.make("org_01HZX8VQXZ9K0M1N2P3Q4R5S6T")

const apiKey = HeraConfig.secret("RUNS_API_KEY", Schema.NonEmptyString)

const digest = (value: string) => Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))

/**
 * Admits the holder of `RUNS_API_KEY` (sent as `x-api-key`) as the demo org. The org never comes
 * from the request, so a caller cannot name another tenant's object. An unset key is a 503.
 */
export const authenticate = Hera.fn("Auth.authenticate")(function* (env: Env, request: Request, ctx: HeraCtxShape) {
  const expected = yield* apiKey.effect({ ...env }).pipe(Effect.mapError(HeraError.fromConfigError))
  const presented = request.headers.get("x-api-key")
  if (presented === null) return null
  // Equal-length digests, so the comparison takes the same time whatever was presented.
  const [a, b] = yield* Effect.all([digest(presented), digest(HeraConfig.unwrap(expected))])
  if (!crypto.subtle.timingSafeEqual(a, b)) return null
  const tenant: HeraTenantCtxShape = {
    orgId: DEMO_ORG,
    requestId: ctx.requestId,
    actorId: Option.none(),
    service: ctx.service,
  }
  return tenant
})
