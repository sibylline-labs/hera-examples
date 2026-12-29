/**
 * The trust step, stated as data for pragma. A delivery is untrusted until its Standard Webhooks
 * signature holds (`webhook.ts`), and only a verified one is queued or sent on. pragma reads these
 * literals to check that; nothing here verifies anything at run time.
 */
import { defineTransition } from "@sibylline-labs/hera/v1/descriptors"

/** @pragma:obj srn:obj:wake-relay/Delivery#raw@1 (entry) */
export type RawDelivery = Uint8Array

/** @pragma:obj srn:obj:wake-relay/Delivery#verified@1 (minted: wake-relay) */
export interface VerifiedDelivery {
  readonly id: string
}

export const verifyDelivery = defineTransition({
  name: "verify-delivery",
  from: ["srn:obj:wake-relay/Delivery#raw@1"],
  to: "srn:obj:wake-relay/Delivery#verified@1",
  anchor: { srn: "srn:secret:wake-relay/WEBHOOK_SECRET" },
})
