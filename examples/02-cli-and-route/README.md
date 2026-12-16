# 02 · CLI and route from one contract

One Effect contract served two ways: a Worker route that answers with HAL `_links`, and a CLI verb with the same payload and the same links. An agent can follow `next` on either surface, over HTTP by `href` or on the command line by `verb`.

## Files

| File | Holds |
|---|---|
| `src/contract.ts` | Schemas, error codes, and the links builders both surfaces share |
| `src/widgets.ts` | The domain logic, on runtime-neutral imports |
| `src/worker.ts` | The HTTP routes |
| `src/cli/manifest.ts` | The CLI as pure data: routing, flags, help and completion |
| `src/cli/handlers.ts` | The verb handlers, loaded only when a verb runs |
| `bin/widgets.ts` | The binary |
| `test/route.test.ts`, `test/cli.test.ts` | Both surfaces against the same links |
| `alchemy.run.ts` | The deploy stack |

## Run

```bash
bun run test     # routes on workerd, CLI in Node
bun run dev      # the API on localhost, no Cloudflare account needed
bun run deploy   # to your Cloudflare account
```

The CLI reads the same sample data locally. From this directory, `bun link` puts `widgets` on your PATH:

```bash
widgets list --output json
widgets show w_beta
widgets show w_beta --output json --links next
```

## Copy this

1. Build `_links` in one function per response and call it from both surfaces. A `next` link carries an `href` and a `verb`, so neither client guesses.
2. Follow a link only through `HeraCli.hal.resolveAction(body, { verbs })`. It returns an argv array, and only for a verb on your allowlist. Never join a link into shell text.
3. Let callers choose the links budget: `X-Links-Mode` over HTTP, `--links` on the command line. Refuse a value you do not know.
4. Import `@sibylline-labs/hera/fn`, `/error` and `/hal` in shared code. The root import is the Worker plane and does not load outside workerd.
5. In the binary, call `runPure` first. `--help` and completion then answer without loading a handler or `effect`.

## Errors

A failed command prints `ERROR`, `slug:`, `fix:` and `docs:` lines on stderr and exits with a fixed code.

### widgets-invalid-id

Exit 2. The operand is not a widget id (`w_` and 3 to 32 lowercase letters or digits).

### widgets-not-found

Exit 3. No widget has that id. `widgets list` prints every id.
