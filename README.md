# hera-examples

Seven small, tested programs built on [`@sibylline-labs/hera`](https://www.npmjs.com/package/@sibylline-labs/hera), the Effect v4 runtime for Cloudflare Workers, Durable Objects and CLIs. Each one installs the published npm packages, runs its Worker tests on workerd, and carries an [Alchemy](https://alchemy.run) stack you can boot locally without a Cloudflare account.

## Pick an example

| Example | Use it when you need | Main Hera surface | State | Secrets to run it for real |
|---|---|---|---|---|
| [01 · Simple API](examples/01-simple-api) | A validated HTTP API with an OpenAPI document | `Hera.router`, `HeraError.codes`, `HeraOpenApi` | none | none |
| [02 · CLI and route](examples/02-cli-and-route) | One contract over HTTP and on the command line | `HeraHal`, `HeraCli` | none | none |
| [03 · Durable Object outbox](examples/03-durable-object-outbox) | State and its events committed together | `TenantDurableObject`, `HeraOutbox`, `Hera.rpcMethod` | SQLite object, queue | none |
| [04 · Durable agent](examples/04-durable-agent) | A tool-calling agent that survives eviction | `Hera.agent`, `Hera.agentTool` | SQLite object | model gateway |
| [05 · Ambient agent](examples/05-ambient-agent) | An agent that watches a stream and earns the right to act | `HeraAmbient` | SQLite object | webhook, admin |
| [06 · Event-driven bus](examples/06-event-driven-bus) | Typed events from a webhook to a queue to an agent wake | `Hera.queueProducer`, `Hera.queueConsumer` | queue, SQLite object | webhook |
| [07 · Mandate edge auth](examples/07-mandate-edge-auth) | Requests signed by an agent within limits a person approved | `Hera.authedRoute`, `resolveAuth` | SQLite object | none (three settings) |

## Run

You need [Bun](https://bun.sh) 1.4 and Node.js 24.

```bash
git clone https://github.com/sibylline-labs/hera-examples
cd hera-examples
bun install

cd examples/01-simple-api
bun run test     # the suite
bun run dev      # the stack on localhost, no Cloudflare account needed
bun run deploy   # to your Cloudflare account
```

From the root, `bun run check` runs everything CI does:

| Command | Checks |
|---|---|
| `bun run typecheck` | Every example, its tests and its stack |
| `bun run lint` | Hera's `ast-grep` rules in every example, plus a planted violation that must be caught |
| `bun run test` | Every suite |
| `bun run smoke` | Each `alchemy.run.ts` boots locally and answers `GET /healthz` |
| `bun run scrub-check` | No private references in files, commits or the branch name |

CI never deploys. It proves that each stack plans, bundles and serves locally, not that it deploys to an account.

## Copy an example into your own repo

Copy the directory, then:

1. Put the `compilerOptions` from `tsconfig.base.json` into its `tsconfig.json`.
2. Point `ruleDirs` in its `sgconfig.yml` at your `node_modules`. Keep that file beside `src/`: Hera's rules match `src/**` relative to it, so from any other directory they match nothing and the scan passes.
3. Keep the versions pinned. Hera is `0.x`, and a minor release may change its API.

Working with a coding agent? Point it at [AGENTS.md](AGENTS.md), which maps each pattern to the file to copy.

## License

[MIT](LICENSE)
