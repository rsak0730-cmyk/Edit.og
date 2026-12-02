// Rotate encrypted Spotify tokens to the current TOKEN_ENCRYPTION_KEY.
//
// Usage (after rotating keys — set TOKEN_ENCRYPTION_KEY to the NEW key and
// TOKEN_ENCRYPTION_KEY_PREVIOUS to the OLD key, then run this):
//
//   node server/scripts/rotate-tokens.mjs
//
// This re-encrypts every stored Spotify token with the current key. Tokens
// already encrypted with the current key (matching fingerprint) are skipped.
// After it succeeds, remove TOKEN_ENCRYPTION_KEY_PREVIOUS and restart.

import { rotateEncryptedTokens } from '../providers/spotify.ts'
import { validateTokenKeys, planKeyRotation } from '../security.ts'
import { getDb } from '../db.ts'

const keys = validateTokenKeys()
if (!keys.ok) {
  console.error('[rotate] TOKEN_ENCRYPTION_KEY validation FAILED:', keys.message)
  console.error('[rotate] Set TOKEN_ENCRYPTION_KEY (and TOKEN_ENCRYPTION_KEY_PREVIOUS if rotating) and re-run.')
  process.exit(1)
}

const plan = planKeyRotation()
console.log('[rotate] rotation state:', plan.action)
if (plan.action === 'none') {
  console.log('[rotate] No rotation in progress (TOKEN_ENCRYPTION_KEY_PREVIOUS is not set). Nothing to do.')
  process.exit(0)
}

console.log('[rotate] TOKEN_ENCRYPTION_KEY:', keys.current, '| previous:', keys.previous)
getDb() // ensure DB is initialized before querying
const result = rotateEncryptedTokens()
console.log('[rotate] done:', JSON.stringify(result))
if (result.failed > 0) {
  console.warn(`[rotate] ${result.failed} token(s) could not be re-encrypted (decryption failed); they were left untouched.`)
}
console.log('[rotate] If all tokens were re-encrypted, you can now remove TOKEN_ENCRYPTION_KEY_PREVIOUS and restart.')
