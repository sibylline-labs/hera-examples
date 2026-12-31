import * as Schema from "effect/Schema"
import { HeraError } from "@sibylline-labs/hera/error"
import type { HalLinks } from "@sibylline-labs/hera/hal"

/**
 * The one contract both surfaces share. The Worker route and the CLI verb decode the same id,
 * return the same `Widget`, and steer to the same next step: an `href` for an HTTP client and a
 * `verb` for an agent driving the CLI.
 */
export const WidgetId = Schema.String.check(Schema.isPattern(/^w_[a-z0-9]{3,32}$/u)).pipe(Schema.brand("WidgetId"))
export type WidgetId = typeof WidgetId.Type

export const Widget = Schema.Struct({
  id: WidgetId,
  name: Schema.String,
  status: Schema.Literals(["draft", "published"]),
}).annotate({ identifier: "Widget" })
export type Widget = typeof Widget.Type

export const WidgetCodes = HeraError.codes("widgets", {
  widget_not_found: { status: 404, publicMessage: "No widget has that id" },
})

export class WidgetNotFound extends WidgetCodes.define("WidgetNotFound", {
  code: "widget_not_found",
  fields: { id: Schema.String },
}) {}

/** The CLI verbs an agent may follow from a `next` link. A follower refuses any other verb. */
export const FOLLOWABLE_VERBS = ["list", "show"] as const

/** One links builder for both surfaces, so the HTTP and CLI `_links` cannot drift apart. */
export const listLinks = (first: Widget | undefined): HalLinks => ({
  self: { href: "/v1/widgets" },
  ...(first === undefined
    ? {}
    : {
        next: {
          verb: "show",
          args: { _: [first.id] },
          href: `/v1/widgets/${first.id}`,
          why: "read the first widget",
        },
      }),
})

export const showLinks = (widget: Widget): HalLinks => ({
  self: { href: `/v1/widgets/${widget.id}` },
  next: { verb: "list", href: "/v1/widgets", why: "back to every widget" },
})
