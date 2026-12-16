type WakeRelayEnv = import("../src/env.ts").Env

declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: typeof import("../src/worker.ts")
  }
  interface Env extends WakeRelayEnv {}
}
