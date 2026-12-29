import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { ActorId, Hera, HeraConfig, type HeraConfigError, HeraError, OrgId } from "@sibylline-labs/hera"
import type { ReplayGuard } from "./replay-guard.ts"

/** Every setting is optional here because a deploy can forget one. `readConfig` refuses the gap. */
export interface Env {
  readonly REPLAY: DurableObjectNamespace<ReplayGuard>
  readonly MANDATE_RP_ID?: string | undefined
  readonly MANDATE_WEBAUTHN_ORIGIN?: string | undefined
  readonly API_ORIGIN?: string | undefined
  readonly ORG_ID?: string | undefined
  readonly MANDATE_PASSKEYS?: string | undefined
}

/** `scheme://host[:port]` with no path or trailing slash, the form `URL.origin` prints. */
const Origin = Schema.String.check(Schema.isPattern(/^https?:\/\/[^/\s]+$/u))
const Coordinate = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/u))

/** One enrolled passkey: which member it belongs to, and the public key to check it with. */
export const Passkey = Schema.Struct({
  member: ActorId,
  credentialId: Schema.NonEmptyString,
  publicKey: Schema.Struct({
    kty: Schema.Literal("EC"),
    crv: Schema.Literal("P-256"),
    x: Coordinate,
    y: Coordinate,
  }),
})
export type Passkey = typeof Passkey.Type

const rpId = HeraConfig.secret("MANDATE_RP_ID", Schema.String)
const webAuthnOrigin = HeraConfig.secret("MANDATE_WEBAUTHN_ORIGIN", Origin)
const apiOrigin = HeraConfig.secret("API_ORIGIN", Origin)
const orgId = HeraConfig.secret("ORG_ID", OrgId)
const passkeys = HeraConfig.secret("MANDATE_PASSKEYS", Schema.fromJsonString(Schema.Array(Passkey)))

/** The operator's log names the setting; the caller's 503 does not. */
const unavailable = (error: HeraConfigError) =>
  Effect.logError("mandate.config_unusable", { setting: error.envKey, status: error.status }).pipe(
    Effect.andThen(
      Effect.fail(
        HeraError.serviceUnavailable("Mandate authentication is not configured", {
          code: error.status === "unconfigured" ? "mandate_unconfigured" : "mandate_invalid_config",
        }),
      ),
    ),
  )

/** All five settings, or a 503. No setting has a default, so a missing one never weakens a check. */
export const readConfig = Hera.fn("MandateAuth.readConfig")(function* (env: Env) {
  return yield* Effect.all({
    rpId: rpId.effect({ ...env }),
    webAuthnOrigin: webAuthnOrigin.effect({ ...env }),
    apiOrigin: apiOrigin.effect({ ...env }),
    orgId: orgId.effect({ ...env }),
    passkeys: passkeys.effect({ ...env }),
  }).pipe(
    Effect.map((read) => ({
      rpId: HeraConfig.unwrap(read.rpId),
      webAuthnOrigin: HeraConfig.unwrap(read.webAuthnOrigin),
      apiOrigin: HeraConfig.unwrap(read.apiOrigin),
      orgId: HeraConfig.unwrap(read.orgId),
      passkeys: HeraConfig.unwrap(read.passkeys),
    })),
    Effect.catchTag("HeraConfigError", unavailable),
  )
})
