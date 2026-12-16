import { env, exports } from "cloudflare:workers"
import { generateP256KeyPair, generateUlid, rootRequestDigest, signCompactEs256Jws } from "@sibylline-labs/mandate"
import { evictDurableObject } from "cloudflare:test"
import { describe, expect, it, vi } from "vitest"
import { routes } from "../src/worker.ts"
import { API, BROAD, delegate, HOST, narrowed, READ, signed, signRoot, WRITE } from "./agents.ts"

const send = (request: Request) => exports.default.fetch(request)
const REPORT = "/v1/reports/rpt_2026q3"
const DRAFT = { method: "POST", body: JSON.stringify({ title: "Fifth quarter" }) }

/** Asserts a refusal, and that it repeats none of the credential back. */
const expectRefused = async (res: Response, status: number, body: object, request?: Request) => {
  const text = await res.text()
  expect({ status: res.status, body: JSON.parse(text) as unknown }).toMatchObject({ status, body })
  expect(res.headers.get("content-type")).toContain("application/problem+json")
  for (const name of ["x-mandate-proof", "x-mandate-pop"]) {
    const sent = request?.headers.get(name)
    if (sent) expect(text).not.toContain(sent)
  }
}

describe("scope narrowing", () => {
  it("lets a narrowed leaf reach the route it covers, as the member who signed the root", async () => {
    const res = await send(await signed(await narrowed(READ), REPORT))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      data: {
        report: { id: "rpt_2026q3", orgId: env.ORG_ID },
        actor: env.TEST_PASSKEY.member,
        scopes: [READ],
      },
    })
  })

  it("refuses the same leaf on the other route", async () => {
    const request = await signed(await narrowed(READ), "/v1/reports", DRAFT)
    await expectRefused(await send(request), 403, { code: "proof_forbidden", mandate_code: "not_covered" }, request)
  })

  it("lets a write leaf draft a report and refuses it a read", async () => {
    const leaf = await narrowed(WRITE)
    const res = await send(await signed(leaf, "/v1/reports", DRAFT))
    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({ data: { report: { title: "Fifth quarter" }, scopes: [WRITE] } })
    await expectRefused(await send(await signed(leaf, REPORT)), 403, { mandate_code: "not_covered" })
  })

  it("cannot be widened when an agent delegates", async () => {
    const leaf = await narrowed(READ)
    const { result } = await delegate(leaf, { scopes: [BROAD], max_depth: 0 })
    expect(result).toMatchObject({ ok: false, code: "widened" })
  })

  it("is refused at the door when an agent signs a wider link by hand", async () => {
    const root = await signRoot({ scopes: [READ] })
    const { request } = root.proof.root
    const link = { ...request, parent_digest: await rootRequestDigest(request), max_depth: 1, scopes: [BROAD] }
    const jws = await signCompactEs256Jws(link, root.key, { typ: "mandate-link+jws" })
    const forged = { proof: { ...root.proof, links: [jws] }, key: root.key }
    await expectRefused(await send(await signed(forged, REPORT)), 403, { mandate_code: "widened" })
  })
})

describe("root trust", () => {
  it("refuses a root signed by a passkey that only claims to be the member's", async () => {
    const forged = await signRoot({}, { keyPair: await generateP256KeyPair() })
    const request = await signed(forged, REPORT)
    await expectRefused(await send(request), 401, { mandate_code: "invalid_signature" }, request)
  })

  it("refuses an unknown credential, and a known one claimed by another member", async () => {
    const unknown = await signRoot({}, { credentialId: "c29tZW9uZS1lbHNl" })
    await expectRefused(await send(await signed(unknown, REPORT)), 401, { code: "signer_not_enrolled" })
    const other = await signRoot({ principal: { _tag: "member", member_id: "act_01HZX8VQXZ9K0M1N2P3Q4R5S6V" } })
    await expectRefused(await send(await signed(other, REPORT)), 401, { code: "signer_not_enrolled" })
  })

  it("refuses a ceremony from another site", async () => {
    const phished = await signRoot({}, { origin: "https://example.net" })
    await expectRefused(await send(await signed(phished, REPORT)), 401, { mandate_code: "origin_mismatch" })
    const otherParty = await signRoot({}, { rpId: "example.net" })
    await expectRefused(await send(await signed(otherParty, REPORT)), 401, { mandate_code: "rp_id_mismatch" })
  })
})

describe("replay", () => {
  it("accepts a signed request once, even when the store is evicted in between", async () => {
    const request = await signed(await narrowed(READ), REPORT)
    expect((await send(request.clone())).status).toBe(200)
    await evictDurableObject(env.REPLAY.getByName(env.TEST_PASSKEY.member))
    await expectRefused(await send(request), 401, { mandate_code: "pop_replayed" }, request)
  })

  it("refuses a nonce spent elsewhere, which this isolate has never seen", async () => {
    const jti = generateUlid()
    const expiresAt = Math.floor(Date.now() / 1000) + 90
    expect(await env.REPLAY.getByName(env.TEST_PASSKEY.member).consume({ jti, expiresAt })).toMatchObject({ value: true })
    const request = await signed(await narrowed(READ), REPORT, {}, { jti })
    await expectRefused(await send(request), 401, { mandate_code: "pop_replayed" })
  })

  it("lets exactly one of several simultaneous copies through", async () => {
    const request = await signed(await narrowed(READ), REPORT)
    const copies = await Promise.all(Array.from({ length: 8 }, () => send(request.clone())))
    expect(copies.map((res) => res.status).sort()).toEqual([200, ...Array<number>(7).fill(401)])
  })

  it("forgets a nonce after it expires", async () => {
    const guard = env.REPLAY.getByName("act_01HZX8VQXZ9K0M1N2P3Q4R5S6W")
    const input = { jti: generateUlid(), expiresAt: Math.floor(Date.now() / 1000) + 1 }
    expect(await guard.consume(input)).toMatchObject({ value: true })
    expect(await guard.consume(input)).toMatchObject({ value: false })
    await vi.waitFor(async () => expect(await guard.consume(input)).toMatchObject({ value: true }), {
      timeout: 5000,
      interval: 250,
    })
  })

  it("answers 503 when the store cannot be reached", async () => {
    const down = { getByName: () => ({ consume: () => Promise.reject(new Error("overloaded")) }) }
    const broken = { ...env, REPLAY: down as unknown as typeof env.REPLAY }
    const request = await signed(await narrowed(READ), REPORT)
    await expectRefused(await routes(broken)(request), 503, { code: "replay_guard_unavailable" })
  })
})

describe("request binding", () => {
  it("refuses a body, path or host other than the signed one", async () => {
    const write = await signed(await narrowed(WRITE), "/v1/reports", DRAFT)
    const tampered = new Request(write.url, { method: "POST", headers: write.headers, body: '{"title":"Forged"}' })
    await expectRefused(await send(tampered), 401, { mandate_code: "pop_body_mismatch" })

    const read = await signed(await narrowed(READ), REPORT)
    const moved = new Request(`${API}/v1/reports/rpt_2026q4`, { headers: read.headers })
    await expectRefused(await send(moved), 401, { mandate_code: "pop_request_mismatch" })
    const elsewhere = new Request(`https://api.example.net${REPORT}`, { headers: read.headers })
    await expectRefused(await send(elsewhere), 401, { mandate_code: "pop_request_mismatch" })
  })

  it("refuses a request honestly signed for another API, sent here under that name", async () => {
    const origin = "https://api.example.net"
    const elsewhere = await signRoot({ scopes: ["mandate:http:request?methods=GET&target=url:api.example.net/v1"] })
    const request = await signed(elsewhere, REPORT, {}, { origin })
    await expectRefused(await send(request), 401, { mandate_code: "pop_request_mismatch" })
  })

  it("refuses an expired chain and a stale signature", async () => {
    const now = Math.floor(Date.now() / 1000)
    const expired = await signRoot({ iat: now - 600, exp: now - 1 })
    await expectRefused(await send(await signed(expired, REPORT)), 401, { mandate_code: "expired" })
    const stale = await signed(await narrowed(READ), REPORT, {}, { iat: now - 120 })
    await expectRefused(await send(stale), 401, { mandate_code: "pop_expired" })
  })

  it("refuses a request with a header missing or unreadable", async () => {
    const full = await signed(await narrowed(READ), REPORT)
    const without = (name: string) => {
      const headers = new Headers(full.headers)
      headers.delete(name)
      return new Request(full.url, { headers })
    }
    await expectRefused(await send(new Request(`${API}${REPORT}`)), 401, { mandate_code: "missing_proof" })
    await expectRefused(await send(without("x-mandate-proof")), 401, { mandate_code: "missing_proof" })
    await expectRefused(await send(without("x-mandate-pop")), 401, { mandate_code: "missing_pop" })
    const garbled = new Request(full.url, { headers: { "x-mandate-proof": "e30", "x-mandate-pop": "x" } })
    await expectRefused(await send(garbled), 401, { mandate_code: "invalid_format" })
  })
})

describe("configuration", () => {
  const SETTINGS = ["MANDATE_RP_ID", "MANDATE_WEBAUTHN_ORIGIN", "API_ORIGIN", "ORG_ID", "MANDATE_PASSKEYS"] as const

  it.each(SETTINGS)("answers 503 to a valid request when %s is unset", async (name) => {
    const request = await signed(await narrowed(READ), REPORT)
    await expectRefused(await routes({ ...env, [name]: undefined })(request), 503, { code: "mandate_unconfigured" })
  })

  it("answers 503 when a setting is malformed", async () => {
    const request = await signed(await narrowed(READ), REPORT)
    const res = await routes({ ...env, API_ORIGIN: `https://${HOST}/` })(request)
    await expectRefused(res, 503, { code: "mandate_invalid_config" })
  })

  it("serves /healthz with no settings at all", async () => {
    const res = await routes({ REPLAY: env.REPLAY })(new Request(`${API}/healthz`))
    expect(res.status).toBe(200)
  })
})
