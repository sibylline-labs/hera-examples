import { HeraAmbient } from "@sibylline-labs/hera"
import { HeraAmbientParams } from "@sibylline-labs/hera/ambient"

/**
 * The stateful parts of the pipeline, declared once. Each brings its own tables as a migration and
 * keeps them in the Durable Object that runs it; none opens a transaction, calls a model or arms an
 * alarm.
 */

/** Messages join one burst per room and thread: 20 s of quiet flushes it, 2 minutes at most. */
export const WINDOW = HeraAmbient.burstWindow({ quiescenceMs: 20_000, maxWindowMs: 120_000 })

/** Every room starts in `shadow`. Once raised, it gets this much a day until feedback lowers it. */
export const PERMIT = HeraAmbient.permit({ defaults: { dailyUninvitedBudget: 2, dailyProposalBudget: 1 } })

/** Whole numbers from 0 to 100 and the descriptions below are all a prompt ever receives from here. */
export const SETTINGS = HeraAmbient.params({
  brevity: { default: 60, min: 20, untrusted: 100, description: "How short replies are" },
  chattiness: { default: 30, max: 80, description: "How often to speak unprompted" },
  humor: { default: 40, untrusted: 10, description: "How often a reply jokes" },
})

/** The body of a settings change: a declared key and a whole number, nothing else. */
export const SettingRequest = HeraAmbientParams.toolContracts(SETTINGS).setSetting.input
export type SettingRequest = typeof SettingRequest.Type
