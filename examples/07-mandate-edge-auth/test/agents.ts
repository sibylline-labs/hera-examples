import { env } from "cloudflare:workers"
import {
  type AttenuateOfflineTerms,
  attenuateOfflineProof,
  exportPublicJwk,
  generateP256KeyPair,
  generateUlid,
  type MandateOfflineProof,
  type MandateRootRequest,
  type P256PublicJwk,
  signHttpRequest,
} from "@sibylline-labs/mandate"
import { createSoftAuthenticator, type SoftAuthenticatorOptions } from "@sibylline-labs/mandate/testing"

export const API = "https://api.example.com"
export const HOST = "api.example.com"
export const BROAD = `mandate:http:request?methods=GET,POST&target=url:${HOST}/v1`
export const READ = `mandate:http:request?methods=GET&target=url:${HOST}/v1/reports`
export const WRITE = `mandate:http:request?methods=POST&target=url:${HOST}/v1/reports`

const P256 = { name: "ECDSA", namedCurve: "P-256" }
const now = () => Math.floor(Date.now() / 1000)

/** A delegated mandate and the key that can use it. */
export interface Holder {
  readonly proof: MandateOfflineProof
  readonly key: CryptoKey
}

const enrolledKeyPair = async (): Promise<CryptoKeyPair> => {
  const { d, ...pub } = env.TEST_PASSKEY.privateKey
  return {
    privateKey: await crypto.subtle.importKey("jwk", { ...pub, d }, P256, true, ["sign"]),
    publicKey: await crypto.subtle.importKey("jwk", pub, P256, true, ["verify"]),
  }
}

/** The human signs a root for an agent's key. `signer` swaps in another passkey. */
export const signRoot = async (
  terms: Partial<MandateRootRequest> = {},
  signer: SoftAuthenticatorOptions = {},
): Promise<Holder> => {
  const human = await createSoftAuthenticator({
    rpId: env.MANDATE_RP_ID,
    origin: env.MANDATE_WEBAUTHN_ORIGIN,
    credentialId: env.TEST_PASSKEY.credentialId,
    keyPair: await enrolledKeyPair(),
    ...signer,
  })
  const agent = await generateP256KeyPair()
  const proof = await human.signRootProof({
    request_id: generateUlid(),
    iat: now(),
    exp: now() + 600,
    max_depth: 2,
    max_uses: 100,
    scopes: [BROAD],
    principal: { _tag: "member", member_id: env.TEST_PASSKEY.member },
    cnf: { jwk: await exportPublicJwk(agent.publicKey) },
    ...terms,
  })
  return { proof, key: agent.privateKey }
}

/** Tries to hand a sub-agent a mandate with `terms`; the result says whether it narrowed. */
export const delegate = async (from: Holder, terms: AttenuateOfflineTerms) => {
  const sub = await generateP256KeyPair()
  const jwk: P256PublicJwk = await exportPublicJwk(sub.publicKey)
  const result = await attenuateOfflineProof(from.proof, from.key, { max_depth: 1, cnf: { jwk }, ...terms })
  return { result, key: sub.privateKey }
}

/** A broad root narrowed to `scope`: the leaf an agent actually sends. */
export const narrowed = async (scope: string): Promise<Holder> => {
  const { result, key } = await delegate(await signRoot(), { scopes: [scope] })
  if (!result.ok) throw new Error(`attenuation failed: ${result.code}`)
  return { proof: result.proof, key }
}

/** Signs `method path body` with the holder's key and answers the request that carries it. */
export const signed = async (
  holder: Holder,
  path: string,
  init: { method?: string; body?: string } = {},
  { origin = API, ...options }: { origin?: string; iat?: number; jti?: string } = {},
): Promise<Request> => {
  const url = `${origin}${path}`
  const { headers } = await signHttpRequest(new Request(url, init), holder.proof, holder.key, options)
  return new Request(url, { ...init, headers })
}
