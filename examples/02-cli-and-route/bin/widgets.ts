#!/usr/bin/env bun
// The CLI entry. `--help`, `--version` and completion answer from the pure manifest; only a verb
// that runs loads the Effect runtime.
import { runPure } from "@sibylline-labs/hera/cli/manifest"
import { program } from "../src/cli/manifest.ts"

const argv = process.argv.slice(2)
const outcome = runPure(program, argv, { stdout: (text) => void process.stdout.write(text), env: process.env })
if (outcome._tag === "Done") process.exit(0)
const { runProgram } = await import("@sibylline-labs/hera/cli/runtime")
// Failure blocks link the README shipped beside this file, then the same section on GitHub.
const packageDir = new URL("..", import.meta.url).pathname.replace(/\/$/, "")
process.exit(
  await runProgram(program, argv, { erisHome: packageDir }, {
    docs: { base: "https://github.com/sibylline-labs/hera-examples/blob/main/examples/02-cli-and-route", path: "README.md" },
  }),
)
