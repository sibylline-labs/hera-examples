import { exports } from "cloudflare:workers"
import { describe, expect, it } from "vitest"

const call = (path: string, init?: RequestInit) => exports.default.fetch(new Request(`https://api.test${path}`, init))
const post = (path: string, body: unknown) =>
  call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })

describe("simple API on workerd", () => {
  it("prices a quote from the decoded body", async () => {
    const res = await post("/v1/quotes", { sku: "blue-widget", quantity: 3 })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, data: { sku: "blue-widget", quantity: 3, totalCents: 3750 } })
  })

  it("refuses a body the schema rejects with value-stripped problem+json", async () => {
    const res = await post("/v1/quotes", { sku: "blue-widget", quantity: 0 })
    expect(res.status).toBe(400)
    expect(res.headers.get("content-type")).toContain("application/problem+json")
    const problem = await res.text()
    expect(JSON.parse(problem)).toMatchObject({ code: "invalid_request_body" })
  })

  it("answers an unknown SKU with the domain error's 404", async () => {
    const res = await call("/v1/products/green-widget")
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ code: "product_not_found", status: 404 })
  })

  it("answers an unrouted path 404 and a wrong method 405 with Allow", async () => {
    expect((await call("/v1/nothing")).status).toBe(404)
    const wrong = await call("/v1/quotes")
    expect(wrong.status).toBe(405)
    expect(wrong.headers.get("allow")).toBe("POST")
  })

  it("serves an OpenAPI 3.1 document whose refs all resolve", async () => {
    const res = await call("/openapi.json")
    const doc = (await res.json()) as { openapi: string; paths: Record<string, unknown>; components: { schemas: Record<string, unknown> } }
    expect(doc.openapi).toBe("3.1.0")
    expect(Object.keys(doc.paths)).toEqual(["/v1/products/{sku}", "/v1/quotes"])
    const refs = [...JSON.stringify(doc).matchAll(/"#\/components\/schemas\/([^"]+)"/g)].map((m) => m[1])
    for (const ref of refs) expect(doc.components.schemas).toHaveProperty(ref!)
  })
})
