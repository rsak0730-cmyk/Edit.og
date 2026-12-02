// Security utilities: credential validation/diagnostics, secret redaction,
// per-IP rate limiting, and symmetric token encryption for OAuth token storage.
// Nothing here ever exposes a credential value to logs or clients.

import { createHmac, createHash, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto'
// (timingSafeEqual is implemented locally below to compare hex strings safely.)
import { config } from './config.ts'

// --- Secret redaction --------------------------------------------------
// Never log or return raw credential values. Mask to a safe, non-reversible form.

export function redact(value: string | undefined | null): string {
  if (!value) return '(unset)'
  if (value.length <= 6) return '(redacted)'
  return `${value.slice(0, 3)}…${value.slice(-3)} (len ${value.length})`
}

// A safe boolean presence indicator for diagnostics.
export function present(value: string | undefined | null): boolean {
  return !!value && value.trim().length > 0
}

// --- Credential validation & diagnostics ---------------------------------

export type CredentialReport = {
  provider: string
  enabled: boolean
  ok: boolean
  missing: string[]
  optional: string[]
  message: string
}

// Which credentials each provider needs to function vs. optional enhancements.
const REQUIRED: Record<string, string[]> = {
  Audius: [], // open API — works without a key; key is for attribution/quota
  Jamendo: ['JAMENDO_CLIENT_ID'],
  YouTube: ['YOUTUBE_API_KEY'],
  Spotify: ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET'],
}

const OPTIONAL: Record<string, string[]> = {
  Audius: ['AUDIUS_API_KEY', 'AUDIUS_API_SECRET'],
  Jamendo: [],
  YouTube: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
  Spotify: ['SPOTIFY_REDIRECT_URI'],
}

// Read presence from the actual env (so diagnostics reflect real config).
function envPresent(name: string): boolean {
  return present(process.env[name])
}

export function validateCredentials(): CredentialReport[] {
  const reports: CredentialReport[] = []

  const checks: { provider: string; enabled: boolean; required: string[]; optional: string[] }[] = [
    { provider: 'Audius', enabled: config.audius.enabled, required: REQUIRED.Audius, optional: OPTIONAL.Audius },
    { provider: 'Jamendo', enabled: config.jamendo.enabled, required: REQUIRED.Jamendo, optional: OPTIONAL.Jamendo },
    { provider: 'YouTube', enabled: config.youtube.enabled, required: REQUIRED.YouTube, optional: OPTIONAL.YouTube },
    { provider: 'Spotify', enabled: config.spotify.enabled, required: REQUIRED.Spotify, optional: OPTIONAL.Spotify },
  ]

  for (const c of checks) {
    if (!c.enabled) {
      reports.push({
        provider: c.provider,
        enabled: false,
        ok: true,
        missing: [],
        optional: [],
        message: 'disabled by configuration',
      })
      continue
    }
    const missing = c.required.filter((n) => !envPresent(n))
    const optional = c.optional.filter((n) => envPresent(n))
    const ok = missing.length === 0
    reports.push({
      provider: c.provider,
      enabled: true,
      ok,
      missing,
      optional,
      message: ok
        ? `credentials present (optional: ${optional.join(', ') || 'none'})`
        : `missing required: ${missing.join(', ')}`,
    })
  }

  return reports
}

// Startup diagnostics: log a clear, redacted summary. Never prints values.
export function logCredentialDiagnostics(): void {
  console.log('[sonora] credential diagnostics (values never printed):')
  for (const r of validateCredentials()) {
    if (!r.enabled) {
      console.log(`  • ${r.provider}: ${r.message}`)
      continue
    }
    if (r.ok) {
      console.log(`  ✓ ${r.provider}: ${r.message}`)
    } else {
      console.warn(`  ✗ ${r.provider}: ${r.message} — provider will be unavailable until configured`)
    }
  }

  // Server-level secrets.
  if (!present(config.sessionSecret) && config.isProd) {
    console.warn('  ✗ SESSION_SECRET: missing in production — sessions will be insecure')
  } else {
    console.log(`  ✓ SESSION_SECRET: ${present(config.sessionSecret) ? 'set' : 'using dev default'}`)
  }
  if (!present(config.databaseUrl)) {
    console.log('  • DATABASE_URL: not set — using default SQLite file')
  } else {
    console.log('  ✓ DATABASE_URL: set')
  }
}

// Strict mode: throw if any enabled provider is missing required credentials.
// Also enforces SESSION_SECRET and TOKEN_ENCRYPTION_KEY in production.
export function assertRequiredCredentials(): void {
  if (!config.strictCredentials) return
  for (const r of validateCredentials()) {
    if (r.enabled && !r.ok) {
      throw new Error(`Missing required credentials for ${r.provider}: ${r.missing.join(', ')}`)
    }
  }
  if (config.isProd && !present(config.sessionSecret)) {
    throw new Error('SESSION_SECRET is required in production')
  }
  if (config.isProd && !present(config.tokenEncryptionKey)) {
    throw new Error('TOKEN_ENCRYPTION_KEY is required in production')
  }
}

// --- Rate limiting (per-IP token bucket, in-memory) ---------------------

type Bucket = { tokens: number; last: number }

export class RateLimiter {
  private buckets = new Map<string, Bucket>()
  private limit: number
  private refillPerSec: number

  constructor(limitPerMinute: number) {
    this.limit = limitPerMinute
    this.refillPerSec = limitPerMinute / 60
  }

  check(key: string): { allowed: boolean; retryAfter: number } {
    if (this.limit <= 0) return { allowed: true, retryAfter: 0 }
    const now = Date.now()
    const b = this.buckets.get(key)
    if (!b) {
      this.buckets.set(key, { tokens: this.limit - 1, last: now })
      return { allowed: true, retryAfter: 0 }
    }
    const elapsed = (now - b.last) / 1000
    b.tokens = Math.min(this.limit, b.tokens + elapsed * this.refillPerSec)
    b.last = now
    if (b.tokens >= 1) {
      b.tokens -= 1
      return { allowed: true, retryAfter: 0 }
    }
    const retryAfter = Math.ceil((1 - b.tokens) / this.refillPerSec)
    return { allowed: false, retryAfter }
  }
}

let limiter: RateLimiter | null = null
export function getRateLimiter(): RateLimiter {
  if (!limiter) limiter = new RateLimiter(config.rateLimitPerMinute)
  return limiter
}

// Best-effort client IP extraction (honors X-Forwarded-For when trusted).
export function clientIp(headers: Headers): string {
  if (config.trustProxy) {
    const xff = headers.get('x-forwarded-for')
    if (xff) return xff.split(',')[0].trim()
  }
  return headers.get('x-real-ip') || headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
}

// --- Token encryption (for OAuth tokens at rest) ----------------------
// AES-256-GCM using a dedicated TOKEN_ENCRYPTION_KEY (a base64-encoded 32-byte
// raw key), fully INDEPENDENT from SESSION_SECRET. Separating the two means
// rotating session signing never invalidates encrypted tokens, and rotating
// the encryption key never forces a session re-issue.
//
// Key rotation: every token is tagged with a KEY FINGERPRINT — a short hash of
// the exact key material that encrypted it — not a positional label. This means
// after rotating (set TOKEN_ENCRYPTION_KEY_PREVIOUS to the old key, put the
// NEW key in TOKEN_ENCRYPTION_KEY), rotateEncryptedTokens() can precisely
// identify which tokens were encrypted with the old key and re-encrypt only
// those, while tokens already on the new key are skipped. After re-encryption,
// the previous key can be dropped.
//
// FAIL-CLOSED: there is intentionally NO hardcoded fallback key. If no
// TOKEN_ENCRYPTION_KEY is configured, encryption/decryption throws. Enforced
// at production startup via validateTokenKeys() / assertRequiredCredentials().

// Fingerprint a key: first 12 hex chars of sha256(key bytes).
function keyFingerprint(keyBuf: Buffer): string {
  return createHash('sha256').update(keyBuf).digest('hex').slice(0, 12)
}

// Validate a base64-encoded raw key is exactly 32 bytes (AES-256).
function parseEncryptionKey(raw: string, label: string): Buffer {
  let buf: Buffer
  try {
    buf = Buffer.from(raw, 'base64')
  } catch {
    throw new Error(`${label} is not valid base64`)
  }
  // Reject non-canonical base64 (Buffer.from is lenient); require exact 32 bytes.
  if (buf.length !== 32) {
    throw new Error(`${label} must be a base64-encoded 32-byte key (got ${buf.length} bytes)`)
  }
  return buf
}

function currentEncryptionKey(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY
  if (!raw) {
    throw new Error('TOKEN_ENCRYPTION_KEY is required to encrypt/decrypt OAuth tokens; no fallback key is provided')
  }
  return parseEncryptionKey(raw, 'TOKEN_ENCRYPTION_KEY')
}

function currentKeyFingerprint(): string {
  return keyFingerprint(currentEncryptionKey())
}

// Look up a key by its fingerprint, trying current then previous.
function keyByFingerprint(fp: string): Buffer {
  const current = currentEncryptionKey()
  if (keyFingerprint(current) === fp) return current
  const rawPrev = process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS
  if (rawPrev) {
    const prev = parseEncryptionKey(rawPrev, 'TOKEN_ENCRYPTION_KEY_PREVIOUS')
    if (keyFingerprint(prev) === fp) return prev
  }
  throw new Error(`no encryption key matches fingerprint ${fp}; token may need key rotation`)
}

export function encryptToken(plain: string): string {
  const key = currentEncryptionKey()
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  // v2: <fingerprint>.base64(iv).base64(tag).base64(data)
  return `v2.${keyFingerprint(key)}.${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`
}

export function decryptToken(payload: string): string {
  const parts = payload.split('.')
  if (parts.length !== 5 || parts[0] !== 'v2') throw new Error('unsupported token format')
  const fp = parts[1]
  const iv = Buffer.from(parts[2], 'base64')
  const tag = Buffer.from(parts[3], 'base64')
  const data = Buffer.from(parts[4], 'base64')
  const decipher = createDecipheriv('aes-256-gcm', keyByFingerprint(fp), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}

// Read the key fingerprint from a token payload without decrypting it.
export function tokenKeyLabel(payload: string): string | null {
  const parts = payload.split('.')
  return parts.length === 5 && parts[0] === 'v2' ? parts[1] : null
}

// --- Key rotation planning ---------------------------------------------

export type KeyRotationPlan = {
  currentConfigured: boolean
  previousConfigured: boolean
  needsRotation: boolean
  action: 'none' | 'configure-current' | 'rotate-and-reencrypt' | 'complete'
  steps: string[]
}

export function planKeyRotation(): KeyRotationPlan {
  const currentConfigured = !!(process.env.TOKEN_ENCRYPTION_KEY || '')
  const previousConfigured = !!(process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS || '')
  const steps: string[] = []
  let action: KeyRotationPlan['action'] = 'none'
  let needsRotation = false

  if (!currentConfigured) {
    action = 'configure-current'
    steps.push('Set TOKEN_ENCRYPTION_KEY to a new base64-encoded 32-byte key.')
  } else if (previousConfigured) {
    // Previous key is set alongside a current key -> a rotation is in progress.
    needsRotation = true
    action = 'rotate-and-reencrypt'
    steps.push('TOKEN_ENCRYPTION_KEY_PREVIOUS is set: tokens encrypted with the old key must be re-encrypted with the current key.')
    steps.push('Run rotateEncryptedTokens() to re-encrypt all stored tokens.')
    steps.push('After re-encryption, remove TOKEN_ENCRYPTION_KEY_PREVIOUS and restart.')
  }

  return { currentConfigured, previousConfigured, needsRotation, action, steps }
}

// Re-encrypt a single encrypted payload with the current key. No-op if the
// payload was already encrypted with the current key (matching fingerprint).
// Returns the new payload, or null if it could not be decrypted (leave untouched).
export function reencryptToken(payload: string): string | null {
  if (tokenKeyLabel(payload) === currentKeyFingerprint()) return payload
  try {
    return encryptToken(decryptToken(payload))
  } catch {
    return null
  }
}

// Validate both encryption keys at startup. Returns a redacted report.
export function validateTokenKeys(): { ok: boolean; current: string; previous: string; message: string } {
  const currentRaw = process.env.TOKEN_ENCRYPTION_KEY || ''
  const previousRaw = process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS || ''
  const current = !!currentRaw
  const previous = !!previousRaw
  if (!current) {
    return { ok: false, current: 'unset', previous: previous ? 'set' : 'unset', message: 'TOKEN_ENCRYPTION_KEY not configured' }
  }
  try {
    parseEncryptionKey(currentRaw, 'TOKEN_ENCRYPTION_KEY')
  } catch (e) {
    return { ok: false, current: 'invalid', previous: previous ? 'set' : 'unset', message: e instanceof Error ? e.message : 'invalid' }
  }
  if (previous) {
    try {
      parseEncryptionKey(previousRaw, 'TOKEN_ENCRYPTION_KEY_PREVIOUS')
    } catch (e) {
      return { ok: false, current: 'set', previous: 'invalid', message: e instanceof Error ? e.message : 'invalid' }
    }
  }
  return {
    ok: true,
    current: 'set',
    previous: previous ? 'set' : 'unset',
    message: previous ? 'TOKEN_ENCRYPTION_KEY set; rotation in progress (previous key available for decryption)' : 'TOKEN_ENCRYPTION_KEY set',
  }
}

// Stateless signed token for PKCE state (tamper-proof, no secret value inside).
export function signState(payload: string): string {
  const sig = createHmac('sha256', config.sessionSecret).update(payload).digest('hex')
  return `${payload}.${sig}`
}

export function verifyState(token: string): string | null {
  const [payload, sig] = token.split('.')
  if (!payload || !sig) return null
  const expected = createHmac('sha256', config.sessionSecret).update(payload).digest('hex')
  // Constant-time compare.
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqualStr(a, b)) return null
  return payload
}

function timingSafeEqualStr(a: Buffer, b: Buffer): boolean {
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

export { createHash, randomBytes }
