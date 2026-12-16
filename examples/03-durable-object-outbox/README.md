# 03: Durable Object with a transactional outbox

An order ledger that keeps one SQLite Durable Object per org. Recording orders writes the rows and stages one event per order in the same transaction, so neither can exist without the other. The object's alarm sends the events to a Cloudflare Queue, and a consumer confirms each order once, however often its event is delivered. Other Workers reach the ledger through a typed RPC entrypoint that decodes its input and keeps domain error codes across the call.

## Files

| File | What it holds |
|---|---|
| `src/contract.ts` | Schemas, branded ids, the event, and the error codes this service owns |
| `src/migrations.ts` | Two schema steps: create the table, then add a column |
| `src/orders.ts` | The SQL: record, find and confirm |
| `src/ledger.ts` | `OrderLedger`, the tenant object, and its outbox sink |
| `src/rpc.ts` | `OrdersRpc`, the entrypoint other Workers bind to |
| `src/clients.ts` | Typed clients for the ledger object and for `OrdersRpc` |
| `src/consumer.ts` | The queue consumer |
| `src/worker.ts` | `GET /healthz`, the queue handler and the class exports |
| `alchemy.run.ts` | The Worker, the Durable Object, the queue and its dead-letter queue |

## Run

```sh
bun run test   # on workerd, with a local queue and the object's own alarm
bun run dev    # local Worker; GET /healthz answers 200
```

Only `/healthz` is public. Orders go through the RPC binding.

## Deploy

```sh
bun run deploy
```

This needs a Cloudflare account and credentials that Alchemy can use. The Worker reads no secrets and no environment variables; its bindings come from `alchemy.run.ts`.

Nothing consumes the dead-letter queue. Add a consumer or an alert before you rely on it, because its messages expire.

## Call it from another Worker

Bind `OrdersRpc` in the calling Worker's stack with `env: { ORDERS: Cloudflare.WorkerEntrypoint<OrdersRpc>(orders, "OrdersRpc") }`, then:

```ts
const orders = ordersClient(env.ORDERS)

const { recorded } = yield* orders.recordOrders({
  orgId,
  orders: [{ orderId: "ord_one", amountCents: 1250 }],
})
```

A duplicate id fails with `order_already_recorded` (409) and records nothing from that call. `OrdersRpc` checks that `orgId` is well formed. It does not check who is asking, so the calling Worker must authenticate its user first.

## Copy this

```ts
return yield* db.transactWithOutbox(function* (tx) {
  const inserted = yield* tx.exec("INSERT INTO orders ... ON CONFLICT (id) DO NOTHING RETURNING id", [orderId])
  if (inserted.rows.length === 0) return yield* new OrderAlreadyRecorded({ orderId })
  yield* tx.enqueueOutbox({ id: event.eventId, type: "order.recorded", payload: event })
  return { recorded: 1 }
})
```

- Stage the event with `tx`, inside the transaction. Never send to the queue from a request.
- Never call `setAlarm`. The commit arms the alarm, and Hera shares it with retries and jobs.
- Put a stable event id in the payload, and let the consumer's write decide whether it is new.
- To change the schema, add a migration. Never edit one that has shipped.
