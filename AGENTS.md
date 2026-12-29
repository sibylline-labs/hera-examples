# AGENTS.md

Instructions for coding agents, whether you are changing this repo or copying a pattern out of it.

## Find the pattern

Open the file named here before you write the same thing elsewhere. Match its shape.

| You are writing | Copy from |
|---|---|
| An HTTP route, its schemas and its errors | `examples/01-simple-api/src/worker.ts`, `src/contract.ts` |
| An OpenAPI document | `examples/01-simple-api/src/openapi.ts` |
| HAL `_links` shared by HTTP and a CLI | `examples/02-cli-and-route/src/contract.ts` |
| A CLI verb and its binary | `examples/02-cli-and-route/src/cli/`, `bin/widgets.ts` |
| A SQLite Durable Object with migrations and an outbox | `examples/03-durable-object-outbox/src/` |
| Worker-to-Worker RPC | `examples/03-durable-object-outbox/src/` |
| A tool-calling agent | `examples/04-durable-agent/src/` |
| An agent that watches a stream | `examples/05-ambient-agent/src/` |
| A signed webhook | `examples/05-ambient-agent/src/` (HMAC), `examples/06-event-driven-bus/src/webhook.ts` (Standard Webhooks) |
| A queue producer and consumer | `examples/06-event-driven-bus/src/flows.ts`, `src/consumer.ts` |
| Event flow declarations | `examples/06-event-driven-bus/src/flows.ts` |
| Architecture declarations (`pragma`) | `examples/06-event-driven-bus/pragma.ts`, `src/boundaries.ts`, the root `pragma.ts` |
| Proof-of-possession auth | `examples/07-mandate-edge-auth/src/` |
| A test on workerd | any `examples/*/test/`, with `vitest.config.ts` beside it |
| A deploy stack | any `examples/*/alchemy.run.ts` |

The API reference is the installed package: `node_modules/@sibylline-labs/hera/docs/`. Check an export in `node_modules/@sibylline-labs/hera/src/` before you use it. Much of what is written about Effect describes v3, and this repo uses v4.

## Rules

- Write logic as `Hera.fn("Service.op")(function* () { ... })`. Do not use `Effect.gen`, `Effect.fn` or `Effect.run*` in `src/`. `alchemy.run.ts` is outside `src/` and uses `Effect.gen`.
- In code a CLI loads, import `@sibylline-labs/hera/fn`, `/error`, `/hal` or `/cli`. The root import needs workerd.
- Decode before you trust. A body is `unknown` until a schema accepts it, and a branded id is made only by decoding.
- Fail closed. If a secret or setting is unset, refuse the request. Never fall back to a default secret or host.
- Declare a service's own error codes with `HeraError.codes`.
- A queue consumer dedupes on the event id, because queues deliver at least once.
- Never call `setAlarm`. Hera's alarm driver owns the one alarm slot.
- Keep test doubles in `test/`. The `no-testing-import-in-src` rule enforces it.
- Keep files under 300 lines.

## Change an example

Every example has the same files: `src/`, `test/`, `alchemy.run.ts`, `sgconfig.yml`, `tsconfig.json`, `vitest.config.ts`, `package.json`, `README.md`.

- The stack returns `{ url }`, and `GET /healthz` at that URL answers 200 with no secret set. `bun run smoke` depends on both.
- `sgconfig.yml` stays in the example directory. Hera's rules match `src/**` relative to it, so a scan from the root checks none of them.
- Use compatibility date `2026-11-24` in both `alchemy.run.ts` and `vitest.config.ts`. A date newer than Alchemy's bundled workerd stops the local stack.
- Pin exact versions, the same in every example. Move the `agents` and `@earendil-works/*` pins together with Hera, which names them as exact peers.

Before you finish, run `bun run check` from the root. While you work, narrow it: `bun scripts/lint.ts 03`, `bun scripts/stack-smoke.ts 03`, or `bun run test` inside the example.

## This repo is public

No tracker keys, private names, private URLs or machine paths in files, commits, branch names or pull requests. `bun run scrub-check` looks for them.
