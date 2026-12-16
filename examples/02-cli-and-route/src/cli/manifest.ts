import { composeProgram, defineArgs, definePlugin, defineVerb, flag, operand } from "@sibylline-labs/hera/cli/manifest"

/**
 * The CLI declared once, as pure data: routing, strict argv, `--help`, `--help --output json` and
 * shell completion all derive from it without loading a handler or `effect`.
 */
export const listArgs = defineArgs({
  flags: { links: flag.string({ summary: "Links budget for --output json", choices: ["full", "next", "none"] }) },
})

export const showArgs = defineArgs({
  flags: { links: flag.string({ summary: "Links budget for --output json", choices: ["full", "next", "none"] }) },
  operands: { id: operand.required({ summary: "Widget id (w_...)" }) },
})

export const program = composeProgram({
  name: "widgets",
  version: "0.1.0",
  plugins: [
    definePlugin({
      name: "widgets",
      commands: {
            list: defineVerb({
              summary: "List every widget",
              ...listArgs,
              json: true,
              load: () => import("./handlers.ts").then((m) => m.listHandler),
            }),
            show: defineVerb({
              summary: "Show one widget",
              ...showArgs,
              json: true,
              load: () => import("./handlers.ts").then((m) => m.showHandler),
            }),
      },
    }),
  ],
})
