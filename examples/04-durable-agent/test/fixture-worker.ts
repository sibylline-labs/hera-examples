import { OrgId } from "@sibylline-labs/hera"
import type { HeraAgentUpstream } from "@sibylline-labs/hera/agent"
import { HeraAgentTest } from "@sibylline-labs/hera/testing/agent"
import { NotesAgent as DeployedAgent } from "../src/worker.ts"

export { default } from "../src/worker.ts"

const { script, text, toolCall, fail } = HeraAgentTest

export const ORGS = {
  invalid: OrgId.make("org_01HZX8VQXZ9K0M1N2P3Q4R5S6A"),
  slow: OrgId.make("org_01HZX8VQXZ9K0M1N2P3Q4R5S6B"),
  failing: OrgId.make("org_01HZX8VQXZ9K0M1N2P3Q4R5S6C"),
}

export const SLOW_REPLY_MS = 1500

const save = toolCall("save_note", { topic: "launch", text: "The launch is on Friday" })
const flag = toolCall("flag_follow_up", { topic: "venue", reason: "Nobody booked a room" })

const SCRIPTS: Readonly<Record<string, HeraAgentUpstream>> = {
  // `topic` is a number: Pi alone would coerce it to "3" and run the handler.
  [ORGS.invalid]: script([toolCall("save_note", { topic: 3, text: "coerced" }), text("Sorry.")]),
  // The second reply is slow, which leaves time to kill the object after the first tool call.
  [ORGS.slow]: script([save, { ...flag, delayMs: SLOW_REPLY_MS }, text("Saved.")]),
  [ORGS.failing]: script([fail("model down")]),
}

/** The deployed class with a scripted model in place of the gateway. Everything else is unchanged. */
export class NotesAgent extends DeployedAgent {
  protected override createEgressUpstream(): HeraAgentUpstream {
    return SCRIPTS[this.orgId] ?? script([save, flag, text("Saved.")])
  }
}
