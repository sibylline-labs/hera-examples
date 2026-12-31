import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Hera, HeraError, OrgId } from "@sibylline-labs/hera"
import type { HeraAuthResolver } from "@sibylline-labs/hera/routes"

/** The operator's bearer, and the org it acts on. The token proves the operator, who may name any org. */
const OperatorHeaders = Schema.Struct({
  authorization: Schema.String.check(Schema.isPattern(/^Bearer \S+$/u)),
  "x-org-id": OrgId,
})
const decodeHeaders = Schema.decodeUnknownOption(OperatorHeaders)

const digest = (value: string) =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))

/** Compares digests of equal length in constant time, so the timing tells nothing about the token. */
const sameToken = Hera.fn("Operator.sameToken")(function* (given: string, expected: string) {
  return crypto.subtle.timingSafeEqual(yield* digest(given), yield* digest(expected))
})

/** Admits the operator. An unset `ADMIN_TOKEN` is 503 for everyone; any other refusal is 401. */
export const operator = (token: string | undefined): HeraAuthResolver =>
  Hera.fn("Operator.resolve")(function* (request: Request, ctx) {
    if (token === undefined || token === "") {
      return yield* HeraError.serviceUnavailable("Operator access is not configured", { code: "secret_unconfigured" })
    }
    const headers = decodeHeaders(Object.fromEntries(request.headers))
    if (Option.isNone(headers)) return null
    const { authorization, "x-org-id": orgId } = headers.value
    if (!(yield* sameToken(authorization.slice("Bearer ".length), token))) return null
    return { requestId: ctx.requestId, service: ctx.service, actorId: Option.none(), actorKind: "admin", orgId }
  })
