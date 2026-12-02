// SONORA backend entry point.
// Run:  node server/index.ts   (Node 22 native TypeScript)
// Env: see .env.example.

import { createServer } from './http.ts'
import { buildRouter } from './routes.ts'
import { config } from './config.ts'
import { getDb } from './db.ts'
import { logCredentialDiagnostics, assertRequiredCredentials, validateTokenKeys, planKeyRotation } from './security.ts'

// Validate required credentials BEFORE serving. In STRICT_CREDENTIALS mode this
// throws and exits; otherwise it logs clear, redacted diagnostics and continues
// (providers with missing creds simply report unavailable).
try {
  assertRequiredCredentials()
} catch (e) {
  console.error('[sonora] credential validation FAILED:', e instanceof Error ? e.message : e)
  process.exit(1)
}

logCredentialDiagnostics()

// Validate the dedicated OAuth token encryption key BEFORE serving. In
// production a missing/invalid key is a hard failure (fail-closed, no
// fallback). Validates both the current and previous (rotation) keys.
const tokenKeys = validateTokenKeys()
if (config.isProd && !tokenKeys.ok) {
  console.error(`[sonora] TOKEN_ENCRYPTION_KEY validation FAILED: ${tokenKeys.message}`)
  process.exit(1)
}
console.log(`[sonora] TOKEN_ENCRYPTION_KEY: ${tokenKeys.ok ? 'valid' : tokenKeys.message} (${tokenKeys.current}, previous: ${tokenKeys.previous})`)
if (tokenKeys.ok && planKeyRotation().needsRotation) {
  console.warn('[sonora] KEY ROTATION in progress — run rotateEncryptedTokens() to re-encrypt stored tokens with the current key')
}

// Initialize the database (creates schema if missing) before serving.
getDb()
console.log(`[sonora] database ready at ${config.databaseUrl || '(default sqlite file)'}`)

const router = buildRouter()
const server = createServer(router)

server.listen(config.port, config.host, () => {
  const addr = server.address()
  const port = typeof addr === 'object' && addr ? addr.port : config.port
  console.log(`[sonora] backend listening on http://${config.host}:${port}/api`)
  console.log(`[sonora] env=${config.nodeEnv} https=${config.forceHttps ? 'enforced' : 'not-enforced'} rateLimit=${config.rateLimitPerMinute}/min`)
  console.log(`[sonora] providers: Audius=${config.audius.enabled} Jamendo=${config.jamendo.enabled} YouTube=${config.youtube.enabled} Spotify=${config.spotify.enabled}`)
})

// Graceful shutdown.
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    console.log(`[sonora] ${sig} received, shutting down`)
    server.close(() => process.exit(0))
  })
}
