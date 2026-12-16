# 05: An ambient agent

An agent that watches a chat platform's rooms and, now and then, speaks. Each signed delivery is
deduped and buffered into a burst per room and thread. When the room goes quiet, a job judges the
burst in three speeds: a cheap deterministic gate that every burst passes (tier 0), a short reply or
proposal under the room's permit (tier 1), and the confirmed work itself (tier 2). Every room starts
in `shadow`, where the agent records what it would have done and says nothing. A room with outsiders
in it always reads as `shadow`. Bad reactions raise the bar for speaking, and a daily budget caps it.
It is built on `HeraAmbient` from `@sibylline-labs/hera`, over one SQLite Durable Object per org.

## Files

| File | What it holds |
|---|---|
| `src/contract.ts` | The delivery and request schemas, and the error codes this service owns |
| `src/consumer.ts` | Stage 1: signature check, decoding, and the trust reading of a room |
| `src/controls.ts` | The burst window, the permit and the control settings, declared once |
| `src/pipeline.ts` | Stages 2 to 4: the contextualiser, the tier 0 decider and the escalator |
| `src/tiers.ts` | The `flush` job, and the reserve, post and confirm steps around the pipeline |
| `src/journal.ts` | The agent's own tables: room trust, decisions and posts |
| `src/watcher.ts` | `Watcher`, the per-org Durable Object, and its jobs |
| `src/auth.ts` | The operator's bearer check |
| `src/worker.ts` | The routes and the class export |
| `alchemy.run.ts` | The Worker, its Durable Object, and the two optional secrets |

## Routes

| Route | Who | What |
|---|---|---|
| `GET /healthz` | anyone | 200 |
| `POST /v1/events` | the chat platform | A delivery signed with `WEBHOOK_SECRET`; answers 202 |
| `GET /v1/scopes/:scope` | operator | The room's policy, settings, decisions and posts |
| `POST /v1/scopes/:scope/posture` | operator | `{ "posture": "shadow" \| "propose" }` |
| `POST /v1/scopes/:scope/settings` | operator | `{ "key": "humor", "value": 70 }` |
| `POST /v1/proposals/:ref/confirm` | operator | Runs the proposed work once; 409 when it is not open |

The platform signs `<timestamp>.<body>` with HMAC-SHA-256 and sends `x-chat-timestamp` and
`x-chat-signature: sha256=<hex>`. Operators send `Authorization: Bearer <ADMIN_TOKEN>` and
`x-org-id: <OrgId>`.

A "post" is a row in the Watcher's `journal_posts` table, so the tests can read it. Put your chat
API call where `src/tiers.ts` says.

## Run

```sh
bun run test   # on workerd: signed deliveries, the Watcher's alarm, and a clock the test moves
bun run dev    # local Worker; GET /healthz answers 200
```

## Deploy

```sh
WEBHOOK_SECRET=... ADMIN_TOKEN=... bun run deploy
```

This needs a Cloudflare account and credentials that Alchemy can use. Both secrets are optional to
deploy and are read from your environment. Without `WEBHOOK_SECRET`, every delivery is refused with
401. Without `ADMIN_TOKEN`, every operator route answers 503.

## Copy this

```ts
const { burst } = yield* self.db.transactSync((tx) => WINDOW.claimDue(tx, now))
const policy = yield* self.db.transactSync((tx) => PERMIT.policy(tx, { scope, trust }, now))
const decision = yield* decider.decide(context, policy) // tier 0: no model, compares with the floors
if (decision.tier === 0) return // shadow, or nothing worth saying: record it and settle the burst
const reserved = yield* self.db.transactSync((tx) => PERMIT.reserve(tx, { scope, trust, kind: "uninvited" }, now))
if (reserved.granted) yield* post(yield* escalator.respond(context, decision.action))
```

Pass `trust` from the consumer on every call, and pass `external` when you cannot tell. Only
`claimProposal` makes the input `dispatch` takes, so no work starts without a confirmation.
