declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: typeof import("../src/worker.ts")
  }
  interface Env extends Readonly<import("../src/env.ts").Env> {}
}
