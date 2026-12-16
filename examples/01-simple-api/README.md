# 01 · Simple API

A public HTTP API in one Worker: routes from `Hera.router`, requests decoded with Effect Schema, errors as RFC 7807 `application/problem+json`, and an OpenAPI 3.1 document generated from the same schemas.

## Files

| File | Holds |
|---|---|
| `src/contract.ts` | Request, response and error schemas, and the service's own error codes |
| `src/catalog.ts` | The domain logic, as `Hera.fn` generators |
| `src/openapi.ts` | The OpenAPI operation table |
| `src/worker.ts` | Routes, router and the Worker's `fetch` |
| `test/api.test.ts` | The behaviour, run on workerd |
| `alchemy.run.ts` | The deploy stack |

## Run

```bash
bun run test     # the suite, on workerd
bun run dev      # the stack on localhost, no Cloudflare account needed
bun run deploy   # to your Cloudflare account
```

```bash
curl -s localhost:1337/v1/quotes -H 'content-type: application/json' \
  -d '{"sku":"blue-widget","quantity":3}'
curl -s localhost:1337/v1/products/green-widget   # 404 problem+json, code product_not_found
curl -s localhost:1337/openapi.json
```

## Copy this

1. Write the schemas once in `contract.ts`. The routes decode with them, and `HeraOpenApi.document` publishes them.
2. Declare the codes your service owns with `HeraError.codes(service, { code: { status } })`, then `define` a class for each. Yield it from a handler and the route answers problem+json at that status.
3. Keep handlers thin: `handler: ({ params }) => findProduct(params.sku)`. The logic lives in `Hera.fn("Service.op")(function* () { ... })`, which names the span.
4. Put the OpenAPI-form path (`/v1/products/{sku}`) on both the route and the operation. `Hera.router` matches it as written.
5. Cap every body with `maxBodyBytes`.
