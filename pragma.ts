/**
 * The repository's architecture declarations. `pragma lint` reads this file and each service's own
 * `pragma.ts` as text and never runs them.
 */
import { defineEstate } from "@sibylline-labs/pragma"

export default defineEstate({ name: "hera-examples" })
