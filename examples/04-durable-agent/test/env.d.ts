declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: typeof import("./fixture-worker.ts")
  }
  interface Env extends Omit<import("../src/env.ts").Env, "AGENTS"> {
    readonly AGENTS: DurableObjectNamespace<import("./fixture-worker.ts").NotesAgent>
  }
}
