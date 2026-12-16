/**
 * Runs each example's suite in turn. Every suite starts its own workerd and transforms Hera on its
 * first request, so running them side by side on a small CI runner starves the first tests.
 *
 *   bun scripts/test.ts            # every example
 *   bun scripts/test.ts 03 07      # some of them
 */
import { spawnSync } from "node:child_process"
import { selected } from "./examples.ts"

const failed: string[] = []
for (const example of selected(process.argv.slice(2))) {
  console.log(`\n== ${example.name}`)
  const out = spawnSync("bun", ["run", "test"], { cwd: example.dir, stdio: "inherit" })
  if (out.status !== 0) failed.push(example.name)
}
if (failed.length > 0) {
  console.error(`\nFAIL ${failed.join(", ")}`)
  process.exit(1)
}
