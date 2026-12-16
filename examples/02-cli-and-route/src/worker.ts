import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Hera, HeraError, HeraHttp } from "@sibylline-labs/hera"
import { HeraHal } from "@sibylline-labs/hera/hal"
import { listLinks, showLinks, WidgetId } from "./contract.ts"
import { listWidgets, showWidget } from "./widgets.ts"

const SERVICE = "widgets"

/** The links budget the caller asked for; an unknown `X-Links-Mode` is refused, never guessed. */
const linksMode = (request: Request) =>
  Hera.fn("Widgets.linksMode")(function* () {
    const mode = HeraHal.parseLinksMode(request.headers.get(HeraHal.LINKS_MODE_HEADER))
    if (mode === undefined) return yield* HeraError.badRequest("Unknown X-Links-Mode", { code: "bad_request" })
    return mode
  })()

const health = Hera.publicRoute({
  method: "GET",
  path: "/healthz",
  service: SERVICE,
  handler: () => Effect.succeed({ status: "ok" }),
})

const list = Hera.publicRoute({
  method: "GET",
  path: "/v1/widgets",
  service: SERVICE,
  handler: ({ request }) =>
    Hera.fn("Widgets.listRoute")(function* () {
      const mode = yield* linksMode(request)
      const { widgets } = yield* listWidgets()
      return HeraHttp.raw(HeraHal.shapeResponse({ widgets }, listLinks(widgets[0]), { mode }))
    })(),
})

const show = Hera.publicRoute({
  method: "GET",
  path: "/v1/widgets/{id}",
  service: SERVICE,
  params: Schema.Struct({ id: WidgetId }),
  handler: ({ request, params }) =>
    Hera.fn("Widgets.showRoute")(function* () {
      const mode = yield* linksMode(request)
      const widget = yield* showWidget(params.id)
      return HeraHttp.raw(HeraHal.shapeResponse(widget, showLinks(widget), { mode }))
    })(),
})

export const routes = Hera.router([health, list, show], {
  door: Hera.defineEntrypoint({
    door: "api",
    exposure: "public",
    auth: [{ kind: "none", because: "a read-only public widget listing" }],
    principals: ["anonymous"],
  }),
})

export default {
  fetch: (request: Request) => routes(request),
} satisfies ExportedHandler
