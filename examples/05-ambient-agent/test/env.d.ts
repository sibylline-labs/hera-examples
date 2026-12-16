declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: typeof import("./fixture-worker.ts")
  }
  interface Env {
    WATCHER: DurableObjectNamespace<import("./fixture-worker.ts").Watcher>
    WEBHOOK_SECRET: string
    ADMIN_TOKEN: string
  }
}
