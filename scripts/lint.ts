/**
 * Lints every example with Hera's ast-grep rules (from the example's own sgconfig.yml), runs the
 * repo rules and their tests from the root, checks the `pragma.ts` declarations, and first proves the Hera rules fire on a planted
 * violation, so a config that matches nothing cannot pass as clean.
 */
import { spawnSync } from "node:child_process"
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ROOT, selected } from "./examples.ts"

const astGrep = join(ROOT, "node_modules", ".bin", "ast-grep")
const run = (args: ReadonlyArray<string>, cwd: string) => {
  const out = spawnSync(astGrep, args, { cwd, encoding: "utf8" })
  return { status: out.status, text: `${out.stdout}${out.stderr}` }
}

const failures: string[] = []

/**
 * The canary is kept as `.txt` so no scan of the tree reports it. It is laid out here as an example
 * would be (an sgconfig.yml beside src/), so it fails exactly when an example's config would.
 */
const canaryDir = join(ROOT, "data", "scratch", "lint-canary")
rmSync(canaryDir, { recursive: true, force: true })
mkdirSync(join(canaryDir, "src"), { recursive: true })
copyFileSync(join(ROOT, "scripts", "lint-canary", "violations.ts.txt"), join(canaryDir, "src", "violations.ts"))
writeFileSync(join(canaryDir, "sgconfig.yml"), `ruleDirs:\n  - ${join(ROOT, "examples", "01-simple-api", "node_modules", "@sibylline-labs", "hera", "rules", "ast-grep")}\n`)
const canary = run(["scan", "--json=compact"], canaryDir)
for (const id of ["hera-single-fn-syntax", "hera-no-raw-effect-run"]) {
  if (!canary.text.includes(`"ruleId":"${id}"`)) failures.push(`canary: ${id} did not fire on scripts/lint-canary`)
}

for (const args of [["scan"], ["test", "--skip-snapshot-tests"]]) {
  const out = run(args, ROOT)
  if (out.status !== 0) failures.push(`repo rules (ast-grep ${args.join(" ")}):\n${out.text}`)
}

const pragma = spawnSync(join(ROOT, "node_modules", ".bin", "pragma"), ["lint", ".", "--strict"], { cwd: ROOT, encoding: "utf8" })
if (pragma.status !== 0) failures.push(`pragma lint:\n${pragma.stdout}${pragma.stderr}`)

for (const example of selected(process.argv.slice(2))) {
  const out = run(["scan"], example.dir)
  if (out.status !== 0) failures.push(`${example.name}:\n${out.text}`)
  else console.log(`ok   ${example.name}`)
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL ${failure}`)
  process.exit(1)
}
