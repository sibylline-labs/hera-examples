import * as Schema from "effect/Schema"
import { HeraError } from "@sibylline-labs/hera"
import type { VerifyHttpErrorCode } from "@sibylline-labs/mandate"

export const ReportId = Schema.String.check(Schema.isPattern(/^rpt_[a-z0-9]{4,32}$/u)).pipe(Schema.brand("ReportId"))
export type ReportId = typeof ReportId.Type

export const ReportParams = Schema.Struct({ id: ReportId })

export const DraftReport = Schema.Struct({
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
})
export type DraftReport = typeof DraftReport.Type

/** The failure codes this service owns. `mandate_code` carries the verifier's own code. */
export const EdgeAuthCodes = HeraError.codes("mandate-edge-auth", {
  proof_rejected: { status: 401, publicMessage: "The mandate proof was not accepted" },
  proof_forbidden: { status: 403, publicMessage: "The mandate does not cover this request" },
  signer_not_enrolled: { status: 401, publicMessage: "The root passkey is not enrolled" },
  report_not_found: { status: 404, publicMessage: "No report has that id" },
})

export class ProofRejected extends EdgeAuthCodes.define("ProofRejected", {
  code: "proof_rejected",
  fields: { mandate_code: Schema.String },
}) {}

export class ProofForbidden extends EdgeAuthCodes.define("ProofForbidden", {
  code: "proof_forbidden",
  fields: { mandate_code: Schema.String },
}) {}

export class SignerNotEnrolled extends EdgeAuthCodes.define("SignerNotEnrolled", { code: "signer_not_enrolled" }) {}

export class ReportNotFound extends EdgeAuthCodes.define("ReportNotFound", {
  code: "report_not_found",
  fields: { id: Schema.String },
}) {}

/** The caller holds a real key but asks for more than it was given. Every other code is a 401. */
const FORBIDDEN: ReadonlyArray<VerifyHttpErrorCode> = [
  "not_covered",
  "widened",
  "depth_exceeded",
  "direct_root_only",
  "scope_unregistered",
]

/** Only the closed code reaches the caller. The verifier's `detail` can quote the proof, so it is dropped. */
export const refusal = (code: VerifyHttpErrorCode): ProofRejected | ProofForbidden =>
  FORBIDDEN.includes(code) ? new ProofForbidden({ mandate_code: code }) : new ProofRejected({ mandate_code: code })
