import { env, exports } from "cloudflare:workers"
import { describe, expect, it, vi } from "vitest"
import worker from "../src/worker.ts"

const KEY = { "x-api-key": "test-api-key" }
const get = (path: string, headers: HeadersInit = KEY) =>
  exports.default.fetch(new Request(`https://agent.test${path}`, { headers }))
const submission = (body: unknown, headers: HeadersInit = KEY) =>
  new Request("https://agent.test/v1/runs", { method: "POST", headers, body: JSON.stringify(body) })
const submit = (body: unknown, headers?: HeadersInit) => exports.default.fetch(submission(body, headers))

describe("routes on workerd", () => {
  // admits: integration: a resubmitted operation id must not start a second run; only the stored receipt knows.
  it("accepts an operation id once and serves what its run wrote", async () => {
    const body = { operationId: "op-route", prompt: "Launch is Friday. Who booked the room?" }
    const first = await submit(body)
    expect(first.status).toBe(202)
    expect(await first.json()).toEqual({ operationId: "op-route", accepted: true })
    expect(await (await submit(body)).json()).toEqual({ operationId: "op-route", accepted: false })

    await vi.waitFor(
      async () =>
        expect(await (await get("/v1/runs/op-route/notes")).json()).toEqual({
          operationId: "op-route",
          status: "done",
          notes: [
            { kind: "note", topic: "launch", text: "The launch is on Friday" },
            { kind: "follow_up", topic: "venue", text: "Nobody booked a room" },
          ],
        }),
      { timeout: 10_000 },
    )
  })

  // admits: integration: an unauthenticated submit would spend the deployer's model budget.
  it("refuses a missing or wrong key with 401", async () => {
    const body = { operationId: "op-denied", prompt: "hello" }
    expect((await submit(body, {})).status).toBe(401)
    expect((await submit(body, { "x-api-key": "wrong" })).status).toBe(401)
    expect((await get("/v1/runs/op-denied/notes", {})).status).toBe(401)
    expect((await get("/v1/runs/op-denied/notes")).status).toBe(404)
  })

  // admits: integration: an unconfigured deploy must refuse before a run is stored, and stay healthy.
  it("answers 503 for what is not configured, and /healthz still answers 200", async () => {
    const bare = { AGENTS: env.AGENTS }
    expect((await worker.fetch(new Request("https://agent.test/healthz"), bare)).status).toBe(200)

    const body = { operationId: "op-unconfigured", prompt: "hello" }
    const noApiKey = await worker.fetch(submission(body), bare)
    expect(noApiKey.status).toBe(503)
    expect(await noApiKey.json()).toMatchObject({ code: "runs_api_key_unconfigured" })

    const { GEMINI_API_KEY: _unset, ...noModelKey } = env
    const refused = await worker.fetch(submission(body), noModelKey)
    expect(refused.status).toBe(503)
    expect(await refused.json()).toMatchObject({ code: "gemini_api_key_unconfigured" })
    expect((await get("/v1/runs/op-unconfigured/notes")).status).toBe(404)
  })
})
