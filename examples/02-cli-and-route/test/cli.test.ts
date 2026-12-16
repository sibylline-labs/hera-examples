import { HeraCli } from "@sibylline-labs/hera/cli"
import { Result } from "effect"
import { describe, expect, it } from "vitest"
import { FOLLOWABLE_VERBS, listLinks, showLinks, type Widget } from "../src/contract.ts"
import { program } from "../src/cli/manifest.ts"

const cli = HeraCli.program(program)

const run = async (argv: ReadonlyArray<string>) => {
  let stdout = ""
  let stderr = ""
  const code = await cli.run(argv, { stdout: (t) => void (stdout += t), stderr: (t) => void (stderr += t) })
  return { code, stdout, stderr }
}

describe("widgets CLI", () => {
  it("prints the route's body and links under --output json", async () => {
    const out = await run(["list", "--output", "json"])
    expect(out.code).toBe(0)
    const body = JSON.parse(out.stdout) as { widgets: Widget[]; _links: unknown }
    expect(body._links).toEqual(listLinks(body.widgets[0]))
  })

  it("follows next through the verb allowlist to the next command", async () => {
    const listed = JSON.parse((await run(["list", "--output", "json"])).stdout) as unknown
    const next = HeraCli.hal.resolveAction(listed, { verbs: FOLLOWABLE_VERBS })
    if (!Result.isSuccess(next)) throw new Error(`refused: ${next.failure.reason}`)
    expect(next.success.argv).toEqual(["show", "w_alpha"])
    const shown = await run([...next.success.argv, "--output", "json"])
    const widget = JSON.parse(shown.stdout) as Widget & { _links: unknown }
    expect(widget._links).toEqual(showLinks(widget))
  })

  it("refuses a next verb outside the allowlist", () => {
    const forged = { _links: { next: { verb: "deploy", args: { _: ["prod"] } } } }
    const next = HeraCli.hal.resolveAction(forged, { verbs: FOLLOWABLE_VERBS })
    expect(Result.isFailure(next) && next.failure.reason).toBe("verb_not_allowed")
  })

  it("exits 2 on a malformed id and 3 on an unknown one, with a failure block", async () => {
    expect((await run(["show", "nope"])).code).toBe(2)
    const missing = await run(["show", "w_zzz"])
    expect(missing.code).toBe(3)
    expect(missing.stderr).toContain("slug: widgets-not-found")
  })
})
