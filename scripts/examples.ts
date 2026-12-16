import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"

export const ROOT = join(import.meta.dirname, "..")

/** Every example directory, in catalogue order. */
export const examples = (): ReadonlyArray<{ readonly name: string; readonly dir: string }> =>
  readdirSync(join(ROOT, "examples"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^\d{2}-/.test(entry.name))
    .map((entry) => ({ name: entry.name, dir: join(ROOT, "examples", entry.name) }))
    .filter((example) => existsSync(join(example.dir, "package.json")))
    .sort((a, b) => a.name.localeCompare(b.name))

/** Only the examples named on the command line, or all of them. */
export const selected = (argv: ReadonlyArray<string>) => {
  const all = examples()
  if (argv.length === 0) return all
  const picked = all.filter((example) => argv.some((arg) => example.name.startsWith(arg)))
  if (picked.length === 0) throw new Error(`no example matches ${argv.join(", ")}`)
  return picked
}
