import * as Schema from "effect/Schema"
import { HeraError } from "@sibylline-labs/hera"

/** A catalogue SKU: lowercase words joined by dashes. */
export const Sku = Schema.String.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)).pipe(Schema.brand("Sku"))
export type Sku = typeof Sku.Type

export const Product = Schema.Struct({
  sku: Sku,
  name: Schema.String,
  unitPriceCents: Schema.Int,
}).annotate({ identifier: "Product" })
export type Product = typeof Product.Type

export const QuoteRequest = Schema.Struct({
  sku: Sku,
  quantity: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1000 })),
}).annotate({ identifier: "QuoteRequest" })
export type QuoteRequest = typeof QuoteRequest.Type

export const Quote = Schema.Struct({
  sku: Sku,
  quantity: Schema.Int,
  totalCents: Schema.Int,
}).annotate({ identifier: "Quote" })
export type Quote = typeof Quote.Type

export const ProductParams = Schema.Struct({ sku: Sku })

/** The failure codes this service owns, each at its status. Hera's own catalogue stays closed. */
export const CatalogCodes = HeraError.codes("simple-api", {
  product_not_found: { status: 404, publicMessage: "No product has that SKU" },
})

/** Renders as RFC 7807 problem+json at 404. */
export class ProductNotFound extends CatalogCodes.define("ProductNotFound", {
  code: "product_not_found",
  fields: { sku: Schema.String },
}) {}
