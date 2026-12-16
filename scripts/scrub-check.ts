/**
 * Refuses private references anywhere the public can read them: every tracked or new file, the
 * branch name, and each commit message since the base. Prints `where:line [rule]`, never the text.
 *
 *   bun scripts/scrub-check.ts [base]      # base defaults to origin/main
 */
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { lstatSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { ROOT } from "./examples.ts"

/** Public standards written `ABC-123`. Any other label of that shape is a tracker key. */
const STANDARD_PREFIXES = new Set(["ABC", "AES", "CVE", "CWE", "ES", "HS", "HTTP", "ISO", "MD", "RFC", "RS", "SHA", "TLS", "UTF"])

/**
 * SHA-256 of private names and tracker prefixes, lowercased, so this file does not list them. Add
 * one with `printf '%s' <name> | shasum -a 256`. Names of published packages are public and stay off it.
 */
const NAMES = new Set([
  "3aa9be6e786ce4e698147496eed7949a70e1b06d838b555662b3f669fcd6621d",
  "bf4bf68699dea329620d6575954cac45eb87f30c33c44159ffe9be879afe47d7",
  "4b8823ed9e5c2392ab4a791913bb8ce41956ea32e308b760eefb97536746dd33",
  "710482eaa280e6b7e9ed98958197686ea52772371d2374089e677ff77eae18eb",
  "69ebd5b4d828836c0ac72672eaad146b2bcf4776354a94baf9e3bc1ff99decab",
  "2c7b1ebe11c52677a549978a2a0c3d5d0dde477f4ce3b56a4d738d5dcc14d117",
  "9fbc76b5aa5a9b792b7f22cc21bfa4761e09a9eb1833fd45ca60d94bfcf4ddd1",
  "a50128d59f482a86171394eb7a2d1824df7c5d2788c4b2cbc5600ead757d5fd9",
])
const PREFIXES = new Set([
  "308373e5b224af605d8b77cb622bd6d9b095e54d75017c1708629dc68d55c691",
  "82fe032bd9337b5dfb99b28717cf8651daac73f2d319e6d6213544660b961ee7",
  "09f5ffef28309853265c4a98d0e56e1be522b6b402d8193594fd05103064fc6a",
  "a92c36e66a25ee99ff862faa8e87987be6c7cd13c3ee661c400a45b0f1e3b132",
  "c4353298d81297190fbe18652e65fb68b4dece4c5215e379a386071b2c9d169a",
  "69b4bcbc6ed36c1de44a75ce1deabd1e2e2482081d8fafcd9ef3bc115d257f92",
  "add93534eeb463800fe0ed0946048d33636dd2a014fab92e8a37f77ce98c740b",
  "aceea3feef0902bbab40e8832bf7b92c2e058348d53602e7652fc571b3b9d3ff",
  "a383bcb77c832a8ff52caace0f4efa8f1639b56b3ad5e32df3c35e8e2ca88f92",
  "9e00521370f53fe0ec983d9397348219eefdc1ab8a1e60275616bc6da340f622",
  "1143da2bc54c495c4be31d3868785d39ffdfd56df5668f0645d8f14d47647952",
  "eba1eba4c8656319ca46f67e4cd9e5718de6177d83deffa2efc9b08b9db9819c",
  "dd1181a5d67fd16436e9da762f651d1468cf49e78beac14d2c729b44ff9ab63f",
  "04ee39eacc258b9ed504db3ac77bbf76bdadb6836787118ef24a4531901042b5",
  "9bdd85331e7570288d1d5a21c2f981b0a85dbee0127d78a6b6ea38b27192e46f",
])

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex")
const TRACKER = /(?<![A-Za-z0-9])([A-Za-z]{2,6})-\d+(?!\d)/g
/** Built from parts so this file does not match itself. */
const PRIVATE_PATHS = new RegExp(["thou" + "ghts/", "/Us" + "ers/", "claude.ai/" + "code", "linear" + "\\.app/"].join("|"))

const isTrackerKey = (prefix: string, next: string) =>
  prefix === prefix.toUpperCase()
    ? !STANDARD_PREFIXES.has(prefix)
    : !/[A-Za-z]/.test(next) && PREFIXES.has(sha256(prefix.toLowerCase()))

const words = (line: string) =>
  line
    .split(/[^A-Za-z0-9]+/)
    .flatMap((word) => word.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Za-z])(?=\d)|(?<=\d)(?=[A-Za-z])/))
    .map((word) => word.toLowerCase())

const rulesOf = (line: string): ReadonlyArray<string> => {
  const rules: string[] = []
  const keys = [...line.matchAll(TRACKER)]
  if (keys.some((m) => isTrackerKey(m[1] ?? "", line.charAt(m.index + m[0].length)))) rules.push("tracker-key")
  if (PRIVATE_PATHS.test(line)) rules.push("private-path")
  if (words(line).some((word) => NAMES.has(sha256(word)))) rules.push("private-name")
  return rules
}

const git = (...args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" })
const hits: string[] = []
const scan = (where: string, text: string) => {
  text.split("\n").forEach((line, index) => {
    for (const rule of rulesOf(line)) hits.push(`${where}:${index + 1} [${rule}]`)
  })
}

const SKIP = new Set(["bun.lock"])
for (const path of git("ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0").filter(Boolean)) {
  if (SKIP.has(path) || lstatSync(join(ROOT, path), { throwIfNoEntry: false })?.isFile() !== true) continue
  scan("path", path)
  scan(path, readFileSync(join(ROOT, path), "utf8"))
}

const base = process.argv[2] ?? "origin/main"
scan("branch", process.env.GITHUB_HEAD_REF ?? git("rev-parse", "--abbrev-ref", "HEAD"))
for (const sha of git("rev-list", `${base}..HEAD`).split("\n").filter(Boolean)) {
  scan(`commit ${sha.slice(0, 8)}`, git("show", "-s", "--format=%B", sha))
}

if (hits.length > 0) {
  console.error(`scrub-check: ${hits.length} private reference(s)`)
  for (const hit of hits) console.error(`  ${hit}`)
  process.exit(1)
}
console.log("scrub-check: clean")
