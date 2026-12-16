import { describe, expect, it } from "vitest"
import { org } from "./support.ts"

/** Scores 0.84 for work: over the default floor of 0.8, under it after one bad reaction. */
const FLAKY = "the deploy test is flaky, open a ticket"
const QUIET_MS = 21_000
const DAY_MS = 86_400_000

const proposing = async () => {
  const room = org()
  await room.say("morning all")
  await room.posture("propose")
  await room.tick(QUIET_MS)
  return room
}

describe("stage 1: the window", () => {
  // admits: integration: a redelivered event must not be judged twice; the dedup row lives in SQLite.
  it("stages a delivery once, however often it is sent", async () => {
    const room = org()
    const event = { id: "evt_same", event: { type: "message", author: "ana", bot: false, text: "hello" } }
    expect(await room.send(event)).toEqual({ http: 202, status: "buffered" })
    expect(await room.send(event)).toEqual({ http: 202, status: "duplicate" })
    await room.tick(QUIET_MS)
    expect((await room.report()).decisions).toMatchObject([{ messages: 1 }])
  })

  // admits: integration: the alarm must wait for a burst that a later message extended, then judge it whole.
  it("joins messages into one burst and judges it once the room is quiet", async () => {
    const room = org()
    await room.say("the deploy test")
    await room.inside((watcher) => void (watcher.clock.aheadMs += 10_000))
    await room.say("is flaky")
    expect(await room.tick(12_000)).toBe(true) // 22 s after the first message, 12 s after the second
    expect((await room.report()).decisions).toEqual([])
    expect(await room.tick(10_000)).toBe(true)
    expect((await room.report()).decisions).toMatchObject([{ messages: 2 }])
    expect(await room.rows("SELECT * FROM ambient_burst_messages")).toEqual([])
  })

  // admits: integration: a bot's own post fed back in would make the agent answer itself.
  it("ignores a bot's post", async () => {
    const room = org()
    const bot = { event: { type: "message", author: "agent", bot: true, text: FLAKY } }
    expect((await room.send(bot)).status).toBe("ignored")
  })
})

describe("tiers 0 and 1: shadow, then propose", () => {
  // admits: integration: a new room must never be spoken in before an operator raises it.
  it("records what it would have done in shadow, and posts nothing", async () => {
    const room = org()
    await room.say(FLAKY)
    await room.tick(QUIET_MS)
    const { decisions, posts } = await room.report()
    expect(decisions).toMatchObject([{ outcome: "shadowed", action: "file_ticket" }])
    expect(posts).toEqual([])
  })

  // admits: integration: the daily budget is the limit on uninvited proposals; it must refuse, then renew.
  it("proposes within the daily budget, refuses past it, and proposes again the next day", async () => {
    const room = await proposing()
    for (const wait of [QUIET_MS, QUIET_MS, DAY_MS]) {
      if (wait === DAY_MS) await room.inside((watcher) => void (watcher.clock.aheadMs += DAY_MS))
      await room.say(FLAKY)
      await room.tick(QUIET_MS)
    }
    const { decisions, posts } = await room.report()
    expect(decisions.map((d) => d.outcome)).toEqual(["silent", "posted", "refused_budget", "posted"])
    expect(posts.map((p) => p.action)).toEqual(["file_ticket", "file_ticket"])
  })

  // admits: integration: a turn that fails must give its budget back, or one outage silences the room for a day.
  it("retries a burst whose reply failed, inside the same budget", async () => {
    const room = await proposing()
    await room.inside((watcher) => void (watcher.failNextRespond = true))
    await room.say(FLAKY)
    await room.tick(QUIET_MS)
    expect((await room.report()).posts).toEqual([])
    await room.tick(91_000) // past the burst's lease, so the next pass claims it again
    const { decisions, posts } = await room.report()
    expect(decisions.at(-1)).toMatchObject({ outcome: "posted", action: "file_ticket" })
    expect(posts).toHaveLength(1)
  })

  // admits: integration: an outsider must never move the agent, whatever posture the room stores.
  it("reads an external room, or one it cannot place, as shadow", async () => {
    for (const guests of [2, undefined]) {
      const room = await proposing()
      await room.say(FLAKY, { guests })
      await room.tick(QUIET_MS)
      const { policy, decisions, posts } = await room.report()
      expect(policy).toMatchObject({ posture: "shadow", storedPosture: "propose" })
      expect(decisions.at(-1)).toMatchObject({ outcome: "shadowed" })
      expect(posts).toEqual([])
    }
  })

  // admits: integration: a guest's text stays a guest's after they leave; the room's latest trust alone would miss it.
  it("keeps a burst external when any message in it was", async () => {
    const room = await proposing()
    await room.say(FLAKY, { guests: 1 })
    await room.say("they left", { guests: 0 })
    await room.tick(QUIET_MS)
    const { policy, decisions } = await room.report()
    expect(policy.posture).toBe("propose")
    expect(decisions.at(-1)).toMatchObject({ outcome: "shadowed", messages: 2 })
  })

  // admits: integration: bad feedback must quiet the agent, once per post and from insiders only.
  it("raises the floors on negative feedback, so the same burst stays silent", async () => {
    const room = await proposing()
    await room.say(FLAKY)
    await room.tick(QUIET_MS)
    const ref = (await room.report()).posts[0]!.ref
    await room.react(ref, "-1", { guests: 1 })
    expect((await room.report()).policy.workFloor).toBe(0.8)
    expect((await room.react(ref, "-1")).status).toBe("accepted")
    await room.react(ref, "-1")
    expect((await room.report()).policy).toMatchObject({ workFloor: 0.87, replyFloor: 0.85 })
    await room.say(FLAKY)
    await room.tick(DAY_MS)
    expect((await room.report()).decisions.at(-1)).toMatchObject({ outcome: "silent" })
  })
})

describe("tier 2: confirmed work", () => {
  const proposed = async () => {
    const room = await proposing()
    await room.say(FLAKY)
    await room.tick(QUIET_MS)
    return { room, ref: (await room.report()).posts[0]!.ref }
  }
  const PAYLOADS = "SELECT payload FROM ambient_permit_posts WHERE kind = 'proposal'"

  // admits: integration: two people confirming at once must not file two tickets; the lease decides while work runs.
  it("runs the work once for two confirmations at once, then purges the payload", async () => {
    const { room, ref } = await proposed()
    expect(await room.rows(PAYLOADS)).toEqual([{ payload: `ana: ${FLAKY}` }])
    const answers = await Promise.all([room.confirm(ref), room.confirm(ref)])
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409])
    const won = answers.find((res) => res.status === 200)!
    expect(await won.json()).toMatchObject({ data: { receipt: expect.stringMatching(/^ticket-\d+$/) } })
    expect(await room.inside((watcher) => watcher.dispatched.length)).toBe(1)
    expect(await room.rows(PAYLOADS)).toEqual([{ payload: null }])
    expect((await room.confirm(ref)).status).toBe(409)
  })

  // admits: integration: failed work must leave the proposal confirmable, under the same idempotency key.
  it("opens the proposal again when the work fails", async () => {
    const { room, ref } = await proposed()
    await room.inside((watcher) => void (watcher.failNextDispatch = true))
    const failed = await room.confirm(ref)
    expect(failed.status).toBe(502)
    expect(await failed.json()).toMatchObject({ code: "work_failed" })
    expect((await room.confirm(ref)).status).toBe(200)
    const [first, second] = await room.inside((watcher) => watcher.dispatched.map((claim) => claim.id))
    expect(second).toBe(first)
  })

  // admits: integration: a guest who joins after the proposal must not see it acted on.
  it("refuses a confirmation once the room is external", async () => {
    const { room, ref } = await proposed()
    await room.say("hi, I am new here", { guests: 1 })
    expect((await room.confirm(ref)).status).toBe(409)
    expect(await room.inside((watcher) => watcher.dispatched.length)).toBe(0)
  })

  // admits: integration: nothing else deletes the quoted messages when nobody ever confirms.
  it("expires an unconfirmed proposal and its payload by its own job", async () => {
    const { room, ref } = await proposed()
    await room.tick(8 * DAY_MS)
    expect(await room.rows("SELECT * FROM ambient_permit_posts WHERE payload IS NOT NULL")).toEqual([])
    expect((await room.confirm(ref)).status).toBe(409)
  })
})

describe("control settings", () => {
  // admits: integration: equal settings must give equal bytes, or every model turn misses the prompt cache.
  it("formats one prompt block for the same settings, in any write order", async () => {
    const write = async (order: ReadonlyArray<readonly [string, number]>) => {
      const room = org()
      await room.say("hello")
      for (const [key, value] of order) await room.operator("/v1/scopes/room/settings", { key, value })
      return (await room.report()).settings
    }
    const block = await write([["humor", 70], ["brevity", 5]])
    expect(await write([["brevity", 5], ["humor", 70]])).toBe(block)
    expect(block).toBe(
      [
        "Control settings (0% to 100%):",
        "- brevity: 20% (How short replies are)",
        "- chattiness: 30% (How often to speak unprompted)",
        "- humor: 70% (How often a reply jokes)",
      ].join("\n"),
    )
  })

  // admits: integration: a setting raised for the team must not follow it into a room with outsiders.
  it("holds a setting to its ceiling in an external room, and refuses an undeclared key", async () => {
    const room = org()
    await room.say("hello", { guests: 3 })
    const set = await room.operator("/v1/scopes/room/settings", { key: "humor", value: 90 })
    expect(await set.json()).toMatchObject({ data: { key: "humor", value: 10 } })
    expect((await room.operator("/v1/scopes/room/settings", { key: "constructor", value: 1 })).status).toBe(400)
  })
})
