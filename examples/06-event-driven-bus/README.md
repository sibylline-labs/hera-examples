# 06 · Event-driven bus

A signed webhook becomes one wake for a sleeping agent. The Worker verifies an Executor MCP Events delivery, maps it to a content-free `bus-envelope@1`, and sends it to a Cloudflare Queue through a typed producer. The consumer records each event once in a Durable Object, then publishes an `agent.nudge` to an agent bus if you configured one. The doors, clients, keys and the signature check are declared as data, so `pragma` can draw and check the service's graph.

```
Executor ──signed POST──▶ webhook ──▶ queue ──▶ consumer ──▶ inbox (dedupe + record)
                                        │           └──────▶ bus (agent.nudge, optional)
                                        └─ 5 failed retries ─▶ dead-letter queue
```

## Files

| File | What it holds |
|---|---|
| `src/flows.ts` | The event flows: what is produced, what is consumed, which queue |
| `src/contract.ts` | The envelope and wake schemas, and the dedupe key |
| `src/env.ts` | The bindings and the three optional values, with `@pragma:key` |
| `src/boundaries.ts` | The trust step: a delivery is raw until its signature holds |
| `src/webhook.ts` | Verify, map, produce |
| `src/consumer.ts` | The queue consumer |
| `src/inbox.ts` | The `KeyedDurableObject` that records each event once |
| `src/nudge.ts` | The outbound bus message |
| `src/worker.ts` | Routes, doors and the Worker's exports |
| `pragma.ts` | What the service accepts, calls and reads. The repository's root `pragma.ts` names the estate |
| `alchemy.run.ts` | The Worker, both queues, the consumer and the inbox binding |

## Routes

- `POST /v1/webhooks/executor`: `202` when queued, `401` when the signature does not hold, and the challenge echoed back during the handshake.
- `GET /v1/wakes`: the newest 50 wakes. It has no authentication. A summary holds ids and event names, never app content, but put auth in front of it before you deploy this for real.
- `GET /healthz`: `200`, with nothing configured.

## Run

```bash
bun run test     # on workerd, with a real queue and Durable Object
bun run dev      # local, no Cloudflare account needed
bun run pragma   # lint the declared boundaries
```

`bun run pragma` runs `pragma lint` from this directory. It needs `ast-grep` on your `PATH`, which `bun run` provides from this example's dependencies.

Swap `lint` for `graph --format mermaid` to see the graph.

## Deploy

`bun run deploy` needs a Cloudflare account. It reads these from your environment. All three are optional, and nothing falls back to a default:

| Variable | If unset |
|---|---|
| `WEBHOOK_SECRET` | Every delivery is refused with `401`. Use a `whsec_` Standard Webhooks secret |
| `BUS_URL`, `BUS_TOKEN` | Wakes are recorded here only. Both must be set before anything is sent |

The queue names are fixed so that they match `src/flows.ts`, so one account holds one copy of this stack. Nothing drains the dead-letter queue. Messages there expire after 14 days, so add a consumer or an alert.

## Copy this

State the flow once, then build both ends from it:

```ts
export const wakesOut = Hera.defineEventProducer({ queue: "wake-events", emits: ["executor.event@1"] })
export const wakesIn = Hera.defineEventConsumer({ queue: "wake-events", consumes: ["executor.event@1"], dead_letter_queue: "wake-events-dlq" })

yield* Hera.queueProducer(wakesOut).send(env.WAKE_EVENTS, "executor.event@1", envelope) // an undeclared kind does not compile
Hera.queueConsumer({ name: "Wakes.consume", flow: wakesIn, schema: Envelope, handler })
```

`pragma` does not read these flows. State each door and outbound hop in `pragma.ts` too, and change both together.

Delivery is at least once. Record the event under its id first, do the side effect second, and mark it done third. A retry then repeats only what did not finish. If the Worker stops between the second and third steps the nudge is sent again with the same publish id.
