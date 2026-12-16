import { Hera } from "@sibylline-labs/hera"
import { ProductNotFound, type Product, type Quote, type QuoteRequest, Sku } from "./contract.ts"

/** A fixed, read-only catalogue. A real service reads a store; the shape of the code stays the same. */
const PRODUCTS: ReadonlyArray<Product> = [
  { sku: Sku.make("blue-widget"), name: "Blue widget", unitPriceCents: 1250 },
  { sku: Sku.make("red-widget"), name: "Red widget", unitPriceCents: 1400 },
]

export const findProduct = Hera.fn("Catalog.find")(function* (sku: Sku) {
  const product = PRODUCTS.find((p) => p.sku === sku)
  if (product === undefined) return yield* new ProductNotFound({ sku })
  return product
})

export const quote = Hera.fn("Catalog.quote")(function* (request: QuoteRequest) {
  const product = yield* findProduct(request.sku)
  const result: Quote = {
    sku: product.sku,
    quantity: request.quantity,
    totalCents: product.unitPriceCents * request.quantity,
  }
  return result
})
