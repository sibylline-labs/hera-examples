import { abortAllDurableObjects, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test"
import { env } from "cloudflare:workers"
import { getTenantStub, OrgId } from "@sibylline-labs/hera"
import { HeraAgentTest } from "@sibylline-labs/hera/testing/agent"
import * as Effect from "effect/Effect"
import { describe, expect, it, vi } from "vitest"
import { OperationId } from "../src/contract.ts"
import { telemetryConfig } from "../src/env.ts"
import { notesTools } from "../src/tools.ts"
import { ORGS, SLOW_REPLY_MS } from "./fixture-worker.ts"

const agent = (orgId: OrgId) => getTenantStub(env.AGENTS, orgId, { useOrgPrefix: true })
type Agent = ReturnType<typeof agent>

const settled = (stub: Agent, operationId: OperationId, status: "done" | "unanswered") =>
  vi.waitFor(async () => expect(await stub.readRun(operationId)).toMatchObject({ status }), { timeout: 10_000 })

const meter = (stub: Agent) => runInDurableObject(stub, (_, state) => HeraAgentTest.meterRows(state.storage.sql))

describe("the agent object on workerd", () => {
  // admits: integration: a coerced argument would store bad data; the strict decode runs inside Pi's tool call.
  it("never runs a tool whose arguments fail the schema", async () => {
    const stub = agent(ORGS.invalid)
    const operationId = OperationId.make("op-invalid")
    await stub.submit({ operationId, prompt: "go" })
    await settled(stub, operationId, "done")
    expect(await stub.readRun(operationId)).toEqual({ operationId, status: "done", notes: [] })
    // Two model requests: the model was told about the error and answered it.
    expect(await meter(stub)).toHaveLength(2)
  })

  // admits: integration: a run must outlive its isolate; only killing the object mid-run drops its memory.
  it("resumes after the object is killed mid-run and writes each tool call once", async () => {
    const operationId = OperationId.make("op-killed")
    await agent(ORGS.slow).submit({ operationId, prompt: "go" })
    await vi.waitFor(async () => expect((await agent(ORGS.slow).readRun(operationId))?.notes).toHaveLength(1), {
      timeout: SLOW_REPLY_MS,
      interval: 20,
    })
    // Not `evictDurableObject`: that waits for the run to finish first, so it would prove nothing.
    await abortAllDurableObjects()

    const restarted = agent(ORGS.slow)
    expect(await restarted.readRun(operationId)).toMatchObject({ status: "running", notes: [{ topic: "launch" }] })
    await runDurableObjectAlarm(restarted)
    await settled(restarted, operationId, "done")
    expect((await restarted.readRun(operationId))?.notes.map((note) => note.topic)).toEqual(["launch", "venue"])
    expect(await restarted.submit({ operationId, prompt: "go" })).toMatchObject({ accepted: false })
  })

  // admits: boundary-io: a call interrupted after its write runs again; the real primary key must absorb it.
  it("writes one note when a tool call is replayed with the same call id", async () => {
    const stub = agent(OrgId.make("org_01HZX8VQXZ9K0M1N2P3Q4R5S6F"))
    const texts = await runInDurableObject(stub, async (instance, state) => {
      const call = { callId: "call_0_0", session: "1", operationId: "op-replayed" }
      const saveNote = notesTools(instance)[0]!
      await Effect.runPromise(saveNote.execute({ topic: "launch", text: "first" }, call))
      await Effect.runPromise(saveNote.execute({ topic: "launch", text: "replayed" }, call))
      return state.storage.sql.exec("SELECT text FROM notes").toArray()
    })
    expect(texts).toEqual([{ text: "first" }])
  })

  // admits: integration: a failed run must end as unanswered, not stay "running" forever.
  it("stores a failed run as unanswered", async () => {
    const stub = agent(ORGS.failing)
    const operationId = OperationId.make("op-failing")
    await stub.submit({ operationId, prompt: "go" })
    await settled(stub, operationId, "unanswered")
  })

  // admits: integration: spend is attributed from these rows; a missing operation id loses it.
  it("meters every model request under its operation id", async () => {
    const stub = agent(OrgId.make("org_01HZX8VQXZ9K0M1N2P3Q4R5S6D"))
    const operationId = OperationId.make("op-metered")
    await stub.submit({ operationId, prompt: "go" })
    await settled(stub, operationId, "done")
    const rows = await meter(stub)
    expect(rows.map((row) => [row.operationId, row.inputTokens, row.candidatesTokens])).toEqual([
      [operationId, 10, 5],
      [operationId, 10, 5],
      [operationId, 10, 5],
    ])
  })
})

describe("telemetry", () => {
  interface Span {
    readonly name: string
    readonly traceId: string
  }
  interface Export {
    readonly resourceSpans: ReadonlyArray<{ readonly scopeSpans: ReadonlyArray<{ readonly spans: ReadonlyArray<Span> }> }>
  }
  const sent = async () =>
    (await (await fetch("https://sent.test/")).json()) as ReadonlyArray<{ url: string; body: string }>

  // admits: boundary-io: the spans must reach the sink as OTLP in one trace, without the prompt or the notes.
  it("posts the run's spans to the configured sink, in one trace and without content", async () => {
    const orgId = OrgId.make("org_01HZX8VQXZ9K0M1N2P3Q4R5S6E")
    const stub = agent(orgId)
    const operationId = OperationId.make("op-traced")
    await stub.submit({ operationId, prompt: "a private prompt" })
    await settled(stub, operationId, "done")

    const spans = await vi.waitFor(
      async () => {
        const posts = (await sent()).filter((post) => post.body.includes(orgId))
        const found = posts
          .flatMap((post) => (JSON.parse(post.body) as Export).resourceSpans)
          .flatMap((resource) => resource.scopeSpans)
          .flatMap((scope) => scope.spans)
        expect(found.map((span) => span.name).sort()).toEqual([
          "chat gemma-4-26b-a4b-it",
          "chat gemma-4-26b-a4b-it",
          "chat gemma-4-26b-a4b-it",
          "execute_tool flag_follow_up",
          "execute_tool save_note",
          "invoke_agent notes",
        ])
        return found
      },
      { timeout: 10_000 },
    )
    expect(new Set(spans.map((span) => span.traceId)).size).toBe(1)

    const everything = await sent()
    // The sink is the only host anything was sent to: no model request left the object.
    expect(new Set(everything.map((post) => post.url))).toEqual(new Set(["https://otlp.test/v1/traces"]))
    expect(JSON.stringify(everything)).not.toContain("a private prompt")
    expect(JSON.stringify(everything)).not.toContain("The launch is on Friday")
  })

  // admits: algorithmic: half a sink config must export nothing rather than send a token to a guessed host.
  it("exports nothing unless both the URL and the token are set", () => {
    const { LOGFIRE_BASE_URL: _url, ...noUrl } = env
    const { LOGFIRE_WRITE_TOKEN: _token, ...noToken } = env
    expect(telemetryConfig(noUrl)).toBeUndefined()
    expect(telemetryConfig(noToken)).toBeUndefined()
    expect(telemetryConfig(env)).toMatchObject({ contentExport: false, environment: "test" })
  })
})
