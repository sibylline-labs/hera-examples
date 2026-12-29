# 04: Durable agent

An agent that outlives its process. `Hera.agent` hosts it in a Durable Object, one object per org. A submit returns as soon as the prompt is stored. The run then continues on the object's alarm, so a restart in the middle picks up where it stopped. The agent has two typed tools, each safe to run twice. Every model request is metered, and each run can be exported as OpenTelemetry spans. The agent asks for a model tier and an effort (`flash` at `low`, falling back to `general`), and Hera picks the model.

## Files

| File | What it holds |
|---|---|
| `src/contract.ts` | The request schema, the `OperationId` brand, the run view and the 404 error |
| `src/env.ts` | What the Worker reads from its environment, and the model and telemetry settings built from it |
| `src/auth.ts` | The API key check that resolves a caller to an org |
| `src/tools.ts` | The SQL tables and the two tools, `save_note` and `flag_follow_up` |
| `src/agent.ts` | `NotesAgent`: the agent definition, run status and the `invoke_agent` span |
| `src/worker.ts` | The routes and the class export |
| `alchemy.run.ts` | The Worker, the Durable Object binding and the deployer's secrets |
| `test/fixture-worker.ts` | The same class with a scripted model. It never ships |

## Routes

| Route | Answer |
|---|---|
| `GET /healthz` | 200, with nothing configured |
| `POST /v1/runs` | 202 `{ operationId, accepted }`. Body: `{ operationId, prompt }`. Sending the same `operationId` again answers `accepted: false` and starts nothing |
| `GET /v1/runs/{operationId}/notes` | The run's `status` and the notes its tools wrote |

The two `/v1` routes need the `x-api-key` header, because each run spends your model budget. This example serves one fixed demo org: whoever holds the key acts as that org. The org never comes from the request. In a real service, look it up from the verified credential in `src/auth.ts`.

`Hera.agent` also has a `cancel({ operationId })` method on the object. This example does not route it.

## Run

```bash
bun run test   # on workerd, with a scripted model and no network
bun run dev    # local Worker; needs no Cloudflare account
```

## Deploy

`bun run deploy` needs a Cloudflare account. It reads these names from your environment and binds each one that is set as a secret:

| Name | Needed for | If unset |
|---|---|---|
| `RUNS_API_KEY` | both `/v1` routes | 503 |
| `CF_ACCOUNT_ID`, `AI_GATEWAY_ID` | the AI Gateway that model requests go through | a submit answers 503 |
| `GEMINI_API_KEY` | the model | a submit answers 503 |
| `AI_GATEWAY_TOKEN` | optional: a gateway that requires authentication | no token is sent |
| `LOGFIRE_BASE_URL`, `LOGFIRE_WRITE_TOKEN` | optional: span export, only when both are set | nothing is exported |

Spans carry names, timings and token counts. Prompts, notes and replies stay in the object (`contentExport: false`).

## Copy this

Key a tool's side effect on `callId`. A call that a restart interrupts runs again with the same id, and the primary key makes the second write do nothing.

```ts
Hera.agentTool({
  name: "save_note",
  description: "Save one fact.",
  input: Schema.Struct({ topic: Schema.String, text: Schema.String }),
  execute: ({ topic, text }, { callId }) =>
    Hera.fn("Notes.save")(function* () {
      yield* host.db.exec("INSERT OR IGNORE INTO notes (call_id, topic, text) VALUES (?, ?, ?)", [callId, topic, text])
      return "recorded"
    })(),
})
```

To test it, subclass the agent under `test/` and override `createEgressUpstream()` to return `HeraAgentTest.script([...])`.
