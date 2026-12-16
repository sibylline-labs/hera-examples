import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { ErisError, fn, HeraCli } from "@sibylline-labs/hera/cli"
import type { LinksMode } from "@sibylline-labs/hera/hal"
import { listLinks, showLinks, WidgetId } from "../contract.ts"
import { listWidgets, showWidget } from "../widgets.ts"
import { listArgs, showArgs } from "./manifest.ts"

const print = (ctx: { readonly isJson: boolean; readonly stdout: (text: string) => void }, value: object) =>
  ctx.stdout(ctx.isJson ? `${JSON.stringify(value)}\n` : `${JSON.stringify(value, null, 2)}\n`)

const mode = (links: string | undefined): LinksMode => (links === "next" || links === "none" ? links : "full")

export const listHandler = HeraCli.handler(listArgs, (args, ctx) =>
  fn("WidgetsCli.list")(function* () {
    const { widgets } = yield* listWidgets()
    print(ctx, HeraCli.hal.respond(ctx, { widgets }, listLinks(widgets[0]), { mode: mode(args.links) }))
  })(),
)

export const showHandler = HeraCli.handler(showArgs, (args, ctx) =>
  fn("WidgetsCli.show")(function* () {
    const id = yield* Schema.decodeUnknownEffect(WidgetId)(args.id).pipe(
      Effect.mapError(() =>
        ErisError.usage("widgets-invalid-id", { what: `widgets show: "${args.id}" is not a widget id`, fix: "widgets list" }),
      ),
    )
    const widget = yield* showWidget(id).pipe(
      Effect.mapError(() =>
        ErisError.precondition("widgets-not-found", { what: `widgets show: no widget ${id}`, fix: "widgets list" }),
      ),
    )
    print(ctx, HeraCli.hal.respond(ctx, widget, showLinks(widget), { mode: mode(args.links) }))
  })(),
)
