/**
 * Boots each example's `alchemy.run.ts` with `alchemy dev` under an empty environment (no
 * Cloudflare account, no credentials, a throwaway HOME), then sends GET /healthz to the URL
 * the stack returns. A stack that fails to plan, bundle or serve fails the run.
 *
 *   bun scripts/stack-smoke.ts            # every example
 *   bun scripts/stack-smoke.ts 03 07      # some of them
 */
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { join } from "node:path"
import { ROOT, selected } from "./examples.ts"

const BOOT_TIMEOUT_MS = 90_000

const smoke = async (name: string, dir: string): Promise<string | undefined> => {
  mkdirSync(join(ROOT, "data", "scratch"), { recursive: true })
  const home = mkdtempSync(join(ROOT, "data", "scratch", "smoke-home-"))
  const child = spawn(join(dir, "node_modules", ".bin", "alchemy"), ["dev", "--no-input", "--stage", "smoke"], {
    cwd: dir,
    detached: true,
    env: { PATH: process.env.PATH ?? "", HOME: home, USER: "smoke", DO_NOT_TRACK: "1", NO_COLOR: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  })
  let log = ""
  child.stdout.on("data", (chunk: Buffer) => (log += chunk.toString()))
  child.stderr.on("data", (chunk: Buffer) => (log += chunk.toString()))
  try {
    const deadline = Date.now() + BOOT_TIMEOUT_MS
    let url: string | undefined
    while (Date.now() < deadline && child.exitCode === null) {
      if (/\bERROR\b/.test(log)) return `${name}: stack error\n${log}`
      url = /url: '(http:\/\/localhost:\d+)'/.exec(log)?.[1]
      if (url !== undefined) break
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
    if (url === undefined) return `${name}: no url before timeout or exit\n${log}`
    const res = await fetch(`${url}/healthz`)
    const body = await res.text()
    if (res.status !== 200) return `${name}: GET /healthz answered ${res.status}: ${body}`
    console.log(`ok   ${name}  ${url}/healthz -> 200`)
    return undefined
  } finally {
    if (child.pid !== undefined && child.exitCode === null) process.kill(-child.pid, "SIGTERM")
    await new Promise((resolve) => setTimeout(resolve, 500))
    rmSync(home, { recursive: true, force: true })
  }
}

const failures: string[] = []
for (const example of selected(process.argv.slice(2))) {
  const failure = await smoke(example.name, example.dir)
  if (failure !== undefined) failures.push(failure)
}
if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL ${failure}`)
  process.exit(1)
}
