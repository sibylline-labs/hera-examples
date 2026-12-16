import { HeraOpenApi, type HeraOpenApiOperation } from "@sibylline-labs/hera/openapi"
import { Product, ProductParams, Quote, QuoteRequest } from "./contract.ts"

const operations: ReadonlyArray<HeraOpenApiOperation> = [
  {
    operationId: "productsGet",
    method: "GET",
    path: "/v1/products/{sku}",
    params: ProductParams,
    responses: { "200": { description: "The product", schema: Product } },
  },
  {
    operationId: "quotesCreate",
    method: "POST",
    path: "/v1/quotes",
    body: QuoteRequest,
    responses: { "200": { description: "The priced quote", schema: Quote } },
  },
]

/** The published contract, generated from the same schemas the routes decode with. */
export const openApiDocument = HeraOpenApi.document({
  info: { title: "Simple API", version: "1.0.0" },
  operations,
})
