# Review criteria

Checks for every pull request in this repository. These examples are copied into other projects, so
review each one as code somebody will deploy. `AGENTS.md` holds the authoring rules in full.

## Trust boundaries

- **Fail closed.** An unset secret or setting refuses the request. No default secret, host or key.
- **Decode before trusting.** A body is `unknown` until a schema accepts it, and a branded id is made only by decoding.
- **A bearer goes only to its configured host.** A token without its URL is never sent.
- **Verify before parsing.** A signed delivery is parsed only after its signature holds, and every refusal looks the same to the caller.
- **No test doubles in `src/`.** `testing` exports and fakes stay in `test/`.
- **No raw error text in logs.** Log the error's name and a stable code, never a credential or a caught message.

## Delivery and storage

- **A queue consumer dedupes on the event id**, because queues deliver at least once.
- **Constructors write nothing.** A Durable Object initialises on first use.
- **Never call `setAlarm`.** Hera's alarm driver owns the one alarm slot.

## Shape

- **Effects are written with `Hera.fn`**, not `Effect.gen`, `Effect.fn` or `Effect.run*` in `src/`.
- **A regex in `Schema.isPattern` has the `u` flag**, or it is left out of the OpenAPI document.
- **`pragma.ts` matches the code.** A new door, outbound call or key is declared in the same change.
- **Every example keeps the same file layout**, answers `GET /healthz` with no secret set, and pins exact versions, the same in every example.
- **Files stay under 300 lines.**

## This repository is public

- No tracker keys, private names, private URLs or machine paths in files, commits, branch names or pull requests.
