declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: typeof import("../src/worker.ts")
  }
  interface Env {
    REPLAY: DurableObjectNamespace<import("../src/replay-guard.ts").ReplayGuard>
    MANDATE_RP_ID: string
    MANDATE_WEBAUTHN_ORIGIN: string
    API_ORIGIN: string
    ORG_ID: string
    MANDATE_PASSKEYS: string
    TEST_PASSKEY: {
      member: string
      credentialId: string
      privateKey: import("@sibylline-labs/mandate").P256PrivateJwk
    }
  }
}
