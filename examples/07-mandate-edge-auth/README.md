# 07: Mandate edge auth

A Worker API that an AI agent calls with authority a human signed for. The human uses a passkey to
sign a broad mandate for the agent's key. The agent narrows it to what one task needs. Each request
then carries the whole chain and a one-time signature over that exact request
([`@sibylline-labs/mandate`](https://www.npmjs.com/package/@sibylline-labs/mandate)). The Worker
checks all of it inside `Hera.authedRoute`, with no session and no shared secret.

| Route | Scope the last link must cover |
|---|---|
| `GET /healthz` | none, it is public |
| `GET /v1/reports/{id}` | `mandate:http:request?methods=GET&target=url:<host>/v1/reports/<id>` |
| `POST /v1/reports` | `mandate:http:request?methods=POST&target=url:<host>/v1/reports` |

A scope covers every path below its target, so `methods=GET&target=url:<host>/v1/reports` reads
every report and creates none.

## Files

- `src/contract.ts`: request schemas, error codes, and which verifier codes are a 403.
- `src/config.ts`: the five settings. A missing or malformed one is a 503.
- `src/mandate-auth.ts`: the `resolveAuth` that pins the root key and runs `verifyHttpRequest`.
- `src/replay-guard.ts`: the Durable Object that spends each nonce once.
- `src/reports.ts`, `src/worker.ts`: the handlers, the routes and the door.
- `test/agents.ts`: the human and the agents, played by a software passkey. It never ships.

## Run

```sh
bun run test   # on workerd
bun run dev    # /healthz answers 200; protected routes answer 503 until you set the variables
```

## Deploy

`bun run deploy` needs a Cloudflare account. It reads these variables from your environment. The
deploy succeeds without them, but every protected route answers 503 until all five are set. None of
them is a secret.

| Variable | Value |
|---|---|
| `MANDATE_RP_ID` | the WebAuthn relying party your passkeys belong to, such as `example.com` |
| `MANDATE_WEBAUTHN_ORIGIN` | the page where people sign, such as `https://example.com` |
| `API_ORIGIN` | this Worker's public origin, such as `https://api.example.com` |
| `ORG_ID` | the organization every caller acts in, `org_<ULID>` |
| `MANDATE_PASSKEYS` | JSON list of enrolled passkeys: `[{"member":"act_<ULID>","credentialId":"…","publicKey":{"kty":"EC","crv":"P-256","x":"…","y":"…"}}]` |

## Pin the root key

A proof carries its own root public key, and `verifyHttpRequest` checks the signature against that
key. On its own, that shows the chain is consistent. It does not show who signed it: anyone can
generate a key and write any member's id next to it. `pinRootKey` replaces the key in the proof with
the one you enrolled for that member. Do not remove this step. If you keep passkeys in a database,
look them up there instead of in `MANDATE_PASSKEYS`.

## Why not `createMemoryReplayStore`

It remembers nonces in one isolate's memory. Cloudflare runs a Worker in many isolates, in many
cities, and recycles them at any time. A captured request sent to another isolate would be accepted
again. `ReplayGuard` is a Durable Object, so there is one per member worldwide, and it keeps the
nonces in SQLite. It deletes each one after the signature it belongs to is too old to pass.

## Limits

Offline verification cannot count `max_uses` across requests or revoke a mandate early. Keep `exp`
short. To cut someone off at once, remove their passkey from `MANDATE_PASSKEYS` and deploy.

## Copy this

```ts
const verified = yield* Effect.tryPromise({
  try: () => verifyHttpRequest(request, {
    proof, // with the enrolled root key written over the one it came with
    expectedRpId, expectedWebAuthnOrigin, expectedRequestOrigin, // all three, always
    replayStore: replayStore(env.REPLAY, member),
  }),
  catch: () => HeraError.serviceUnavailable("Replay protection is unavailable", { code: "replay_guard_unavailable" }),
})
if (!verified.ok) return yield* refusal(verified.code)
```
