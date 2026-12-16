// The CLI imports this module too, so it uses runtime-neutral subpaths, never the Worker plane.
import { fn } from "@sibylline-labs/hera/fn"
import { type Widget, WidgetId, WidgetNotFound } from "./contract.ts"

/** A fixed sample set; a real service reads its store here and nothing else changes. */
const WIDGETS: ReadonlyArray<Widget> = [
  { id: WidgetId.make("w_alpha"), name: "Alpha", status: "published" },
  { id: WidgetId.make("w_beta"), name: "Beta", status: "draft" },
]

export const listWidgets = fn("Widgets.list")(function* () {
  return { widgets: WIDGETS }
})

export const showWidget = fn("Widgets.show")(function* (id: WidgetId) {
  const widget = WIDGETS.find((w) => w.id === id)
  if (widget === undefined) return yield* new WidgetNotFound({ id })
  return widget
})
