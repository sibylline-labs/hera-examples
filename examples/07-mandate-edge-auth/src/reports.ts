import { Hera, HeraTenantCtx } from "@sibylline-labs/hera"
import { type DraftReport, ReportId, ReportNotFound } from "./contract.ts"

/** A fixed sample set. A real service reads its store here, scoped by `ctx.orgId`. */
const REPORTS = [
  { id: ReportId.make("rpt_2026q3"), title: "Third quarter" },
  { id: ReportId.make("rpt_2026q4"), title: "Fourth quarter" },
]

export const readReport = Hera.fn("Reports.read")(function* (id: ReportId) {
  const ctx = yield* HeraTenantCtx.current
  const report = REPORTS.find((r) => r.id === id)
  if (report === undefined) return yield* new ReportNotFound({ id })
  return { ...report, orgId: ctx.orgId }
})

export const draftReport = Hera.fn("Reports.draft")(function* (draft: DraftReport) {
  const ctx = yield* HeraTenantCtx.current
  const id = ReportId.make(`rpt_${crypto.randomUUID().replaceAll("-", "")}`)
  return { id, title: draft.title, orgId: ctx.orgId }
})
