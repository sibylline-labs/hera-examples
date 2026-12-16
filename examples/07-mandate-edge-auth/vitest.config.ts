import { cloudflareTest } from "@cloudflare/vitest-plugin"
import { exportPrivateJwk, exportPublicJwk, generateP256KeyPair } from "@sibylline-labs/mandate"
import { defineConfig } from "vitest/config"

// A fresh passkey per run, so no key is ever committed. The Worker under test gets the public half,
// as a deploy would. The test signs with the private half.
const passkey = await generateP256KeyPair()
const member = "act_01HZX8VQXZ9K0M1N2P3Q4R5S6T"
const credentialId = "dGVzdC1wYXNza2V5"

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: "./src/worker.ts",
      miniflare: {
        compatibilityDate: "2026-11-24",
        compatibilityFlags: ["nodejs_compat"],
        durableObjects: { REPLAY: { className: "ReplayGuard", useSQLite: true } },
        bindings: {
          MANDATE_RP_ID: "example.com",
          MANDATE_WEBAUTHN_ORIGIN: "https://example.com",
          API_ORIGIN: "https://api.example.com",
          ORG_ID: "org_01HZX8VQXZ9K0M1N2P3Q4R5S6T",
          MANDATE_PASSKEYS: JSON.stringify([
            { member, credentialId, publicKey: await exportPublicJwk(passkey.publicKey) },
          ]),
          TEST_PASSKEY: { member, credentialId, privateKey: { ...(await exportPrivateJwk(passkey.privateKey)) } },
        },
      },
    }),
  ],
})
