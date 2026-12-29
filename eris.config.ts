// The repository's identity and its local CI command. eris reads this file as text and never runs it.
export default {
  kind: "root",
  service: "hera-examples",
  repo: { github: "hera-examples" },
  ci: {
    local: {
      command: "bun scripts/ci.ts",
      gates: {
        typecheck: "bun run typecheck",
        lint: "bun run lint",
        scrub: "bun run scrub-check",
        test: "bun run test",
        smoke: "bun run smoke",
      },
    },
  },
}
