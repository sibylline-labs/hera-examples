import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Hera, type HeraAuthResolver, type HeraCtxShape, HeraError, type HeraTenantCtxShape } from "@sibylline-labs/hera"
import {
  DEFAULT_MAX_PROOF_HEADER_BYTES,
  decodeProofHeader,
  MANDATE_PROOF_HEADER,
  verifyHttpRequest,
} from "@sibylline-labs/mandate"
import { type Env, type Passkey, readConfig } from "./config.ts"
import { refusal, SignerNotEnrolled } from "./contract.ts"
import { replayStore } from "./replay-guard.ts"

/** Who an unverified proof says signed it. The verifier checks the rest of its shape. */
const namesSigner = Schema.is(
  Schema.Struct({
    root: Schema.Struct({
      request: Schema.Struct({ principal: Schema.Struct({ member_id: Schema.String }) }),
      webauthn: Schema.Struct({ credentialId: Schema.String }),
    }),
  }),
)

/**
 * Finds the enrolled passkey the proof claims, and puts its public key into the proof.
 *
 * A proof carries its own root public key, and the verifier checks the signature against that key.
 * Trusting it would let anyone generate a key pair and sign as any member. Overwriting it with the
 * enrolled key means only the member's real passkey can produce a root that verifies.
 */
const pinRootKey = Hera.fn("MandateAuth.pinRootKey")(function* (
  header: string | null,
  passkeys: ReadonlyArray<Passkey>,
) {
  if (header === null || header.trim() === "") return yield* refusal("missing_proof")
  const proof: unknown = decodeProofHeader(header, DEFAULT_MAX_PROOF_HEADER_BYTES)
  if (!namesSigner(proof)) return yield* refusal("invalid_format")
  const { request, webauthn } = proof.root
  const passkey = passkeys.find(
    (enrolled) => enrolled.member === request.principal.member_id && enrolled.credentialId === webauthn.credentialId,
  )
  if (passkey === undefined) return yield* new SignerNotEnrolled({})
  return { member: passkey.member, proof: { ...proof, root: { ...proof.root, public_key_jwk: passkey.publicKey } } }
})

/** Verifies one request and answers the tenant it runs as. Every other outcome is a typed refusal. */
const verifyCaller = Hera.fn("MandateAuth.verify")(function* (env: Env, request: Request, ctx: HeraCtxShape) {
  const config = yield* readConfig(env)
  const { member, proof } = yield* pinRootKey(request.headers.get(MANDATE_PROOF_HEADER), config.passkeys)
  const verified = yield* Effect.tryPromise({
    try: () =>
      verifyHttpRequest(request, {
        proof,
        expectedRpId: config.rpId,
        expectedWebAuthnOrigin: config.webAuthnOrigin,
        expectedRequestOrigin: config.apiOrigin,
        replayStore: replayStore(env.REPLAY, member),
      }),
    catch: () =>
      HeraError.serviceUnavailable("Replay protection is unavailable", { code: "replay_guard_unavailable" }),
  })
  if (!verified.ok) return yield* refusal(verified.code)
  const tenant: HeraTenantCtxShape = {
    requestId: ctx.requestId,
    service: ctx.service,
    orgId: config.orgId,
    // The human at the root answers for the call, whichever agent key signed it.
    actorId: Option.some(member),
    actorKind: "user",
    // What the last hop was given, not what the root was given.
    scopes: verified.leaf.scopes,
  }
  return tenant
})

/**
 * The `resolveAuth` for every protected route. The verifier derives the scope a request needs from
 * its method, host and path, so a new route is closed to every leaf that does not name it.
 */
export const mandateAuth =
  (env: Env): HeraAuthResolver =>
  (request, ctx) =>
    verifyCaller(env, request, ctx)
