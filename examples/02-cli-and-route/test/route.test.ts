import { exports } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { listLinks, showLinks, type Widget } from "../src/contract.ts"

const get = (path: string, headers?: HeadersInit) =>
  exports.default.fetch(new Request(`https://widgets.test${path}`, headers === undefined ? {} : { headers }))

describe("widgets route on workerd", () => {
  it("lists widgets with the shared HAL links", async () => {
    const body = (await (await get("/v1/widgets")).json()) as { widgets: Widget[]; _links: unknown }
    expect(body._links).toEqual(listLinks(body.widgets[0]))
  })

  it("shows one widget and steers back to the list", async () => {
    const body = (await (await get("/v1/widgets/w_beta")).json()) as Widget & { _links: unknown }
    expect(body).toMatchObject({ id: "w_beta", status: "draft" })
    expect(body._links).toEqual(showLinks(body))
  })

  it("honours X-Links-Mode and refuses an unknown one", async () => {
    const lean = (await (await get("/v1/widgets/w_beta", { "x-links-mode": "next" })).json()) as { _links: object }
    expect(Object.keys(lean._links)).toEqual(["next"])
    const none = (await (await get("/v1/widgets/w_beta", { "x-links-mode": "none" })).json()) as object
    expect(none).not.toHaveProperty("_links")
    expect((await get("/v1/widgets", { "x-links-mode": "every" })).status).toBe(400)
  })

  it("answers a bad id 400 and an unknown one 404, as problem+json", async () => {
    expect((await get("/v1/widgets/nope")).status).toBe(400)
    const missing = await get("/v1/widgets/w_zzz")
    expect(missing.status).toBe(404)
    expect(await missing.json()).toMatchObject({ code: "widget_not_found" })
  })
})
