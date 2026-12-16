import * as Effect from "effect/Effect"
import { Hera, HeraHttp } from "@sibylline-labs/hera"
import { findProduct, quote } from "./catalog.ts"
import { ProductParams, QuoteRequest } from "./contract.ts"
import { openApiDocument } from "./openapi.ts"

const SERVICE = "simple-api"

const health = Hera.publicRoute({
  method: "GET",
  path: "/healthz",
  service: SERVICE,
  handler: () => Effect.succeed({ status: "ok" }),
})

const openApi = Hera.publicRoute({
  method: "GET",
  path: "/openapi.json",
  service: SERVICE,
  handler: () => Effect.succeed(HeraHttp.raw(openApiDocument)),
})

const getProduct = Hera.publicRoute({
  method: "GET",
  path: "/v1/products/{sku}",
  service: SERVICE,
  params: ProductParams,
  handler: ({ params }) => findProduct(params.sku),
})

const createQuote = Hera.publicRoute({
  method: "POST",
  path: "/v1/quotes",
  service: SERVICE,
  maxBodyBytes: 4096,
  body: QuoteRequest,
  handler: ({ body }) => quote(body),
})

export const routes = Hera.router([health, openApi, getProduct, createQuote], {
  door: Hera.defineEntrypoint({
    door: "api",
    exposure: "public",
    auth: [{ kind: "none", because: "a read-only price catalogue" }],
    principals: ["anonymous"],
  }),
})

export default {
  fetch: (request: Request) => routes(request),
} satisfies ExportedHandler
