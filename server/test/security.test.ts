// Security module tests: credential validation, secret redaction, token
// encryption + key rotation, rate limiting, PKCE state signing, Spotify OAuth
// browser binding, and disconnect/logout. No network required.
//
// NOTE: env vars are set INSIDE each test body. Setting process.env at the
// top level of a type-stripped .ts test file is unreliable under this Node
// version's test runner, so we set them at the point of use.

import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const sec = await import('../security.ts')

// A valid base64-encoded 32-byte key (AES-256).
const TOK = Buffer.from('01234567890123456789012345678901').toString('base64')
const TOK_PREV = Buffer.from('abcdefghijklmnopqrstuvwxyz012345').toString('base64')

// Provider credential values used by the credential-validation tests.
const CREDS = {
  SESSION_SECRET: 'test-session-secret-for-encryption',
  JAMENDO_CLIENT_ID: 'test-jamendo-id',
  YOUTUBE_API_KEY: 'test-yt-key',
  SPOTIFY_CLIENT_ID: 'test-spotify-id',
  SPOTIFY_CLIENT_SECRET: 'test-spotify-secret',
  AUDIOUS_API_KEY: 'test-audius-key',
  AUDIOUS_API_SECRET: 'test-audius-secret',
}

describe('credential validation', () => {
  test('reports all four providers with correct ok/missing state', () => {
    Object.assign(process.env, CREDS)
    const reports = sec.validateCredentials()
    assert.equal(reports.length, 4)
    const byName = Object.fromEntries(reports.map((r) => [r.provider, r]))
    for (const name of ['Audius', 'Jamendo', 'YouTube', 'Spotify']) {
      assert.equal(byName[name].enabled, true)
      assert.equal(byName[name].ok, true, `${name} should be ok`)
      assert.deepEqual(byName[name].missing, [])
    }
  })

  test('reports optional credentials as configured', () => {
    process.env.AUDIUS_API_KEY = CREDS.AUDIUS_API_KEY
    process.env.AUDIUS_API_SECRET = CREDS.AUDIUS_API_SECRET
    const reports = sec.validateCredentials()
    const audius = reports.find((r) => r.provider === 'Audius')!
    assert.ok(audius.optional.includes('AUDIUS_API_KEY'))
    assert.ok(audius.optional.includes('AUDIUS_API_SECRET'))
  })

  test('reports missing required credentials for a provider', () => {
    process.env.AUDIUS_API_KEY = CREDS.AUDIUS_API_KEY
    delete process.env.JAMENDO_CLIENT_ID
    delete process.env.YOUTUBE_API_KEY
    delete process.env.SPOTIFY_CLIENT_ID
    delete process.env.SPOTIFY_CLIENT_SECRET
    const reports = sec.validateCredentials()
    const jamendo = reports.find((r) => r.provider === 'Jamendo')!
    assert.equal(jamendo.ok, false)
    assert.deepEqual(jamendo.missing, ['JAMENDO_CLIENT_ID'])
  })
})

describe('secret redaction', () => {
  test('redact masks long secrets and never returns the raw value', () => {
    const raw = 'supersecretvalue123456'
    const out = sec.redact(raw)
    assert.ok(!out.includes('supersecret'), 'redacted output must not contain the raw secret')
    assert.ok(out.includes('len'))
  })
  test('redact handles short/empty values', () => {
    assert.equal(sec.redact(''), '(unset)')
    assert.equal(sec.redact(null), '(unset)')
    assert.equal(sec.redact('abc'), '(redacted)')
  })
})

describe('token encryption (dedicated TOKEN_ENCRYPTION_KEY)', () => {
  test('encrypt/decrypt round-trips with the dedicated key', () => {
    process.env.TOKEN_ENCRYPTION_KEY = TOK
    const plain = 'ya29.some-spotify-access-token'
    const enc = sec.encryptToken(plain)
    assert.ok(!enc.includes(plain), 'encrypted payload must not contain the plaintext token')
    assert.equal(sec.decryptToken(enc), plain, 'decrypt must recover the original')
  })
  test('encrypted payload is tagged with the current key fingerprint', () => {
    process.env.TOKEN_ENCRYPTION_KEY = TOK
    const enc = sec.encryptToken('secret')
    const expectedFp = createHash('sha256').update(Buffer.from(TOK, 'base64')).digest('hex').slice(0, 12)
    assert.equal(sec.tokenKeyLabel(enc), expectedFp)
  })
  test('rejects tampered payloads', () => {
    process.env.TOKEN_ENCRYPTION_KEY = TOK
    const enc = sec.encryptToken('secret')
    const tampered = enc.slice(0, -4) + 'AAAA'
    assert.throws(() => sec.decryptToken(tampered))
  })
  test('fails closed with no hardcoded fallback when TOKEN_ENCRYPTION_KEY is absent', async () => {
    // Verify the source never falls back to a literal key, and that the
    // fail-closed guard references TOKEN_ENCRYPTION_KEY (not SESSION_SECRET).
    const fs = await import('node:fs')
    const src = fs.readFileSync(new URL('../security.ts', import.meta.url), 'utf8')
    assert.ok(!/dev-only-insecure-session-secret/.test(src), 'no hardcoded fallback key in security.ts')
    assert.match(src, /TOKEN_ENCRYPTION_KEY is required/, 'encryptionKey must fail closed without TOKEN_ENCRYPTION_KEY')
    assert.ok(!/scryptSync\(config\.sessionSecret/.test(src), 'encryption must not derive from SESSION_SECRET')
  })
  test('validateTokenKeys reports ok when a valid key is set', () => {
    process.env.TOKEN_ENCRYPTION_KEY = TOK
    delete process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS
    const report = sec.validateTokenKeys()
    assert.equal(report.ok, true)
    assert.equal(report.current, 'set')
    assert.equal(report.previous, 'unset')
  })
  test('validateTokenKeys rejects a key that is not 32 bytes', () => {
    process.env.TOKEN_ENCRYPTION_KEY = Buffer.from('short').toString('base64')
    const report = sec.validateTokenKeys()
    assert.equal(report.ok, false)
    assert.match(report.message, /32-byte/)
  })
})

describe('token key rotation', () => {
  test('planKeyRotation reports no rotation when only current key is set', () => {
    process.env.TOKEN_ENCRYPTION_KEY = TOK
    delete process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS
    const plan = sec.planKeyRotation()
    assert.equal(plan.needsRotation, false)
    assert.equal(plan.action, 'none')
  })
  test('planKeyRotation flags rotation when previous key is set', () => {
    process.env.TOKEN_ENCRYPTION_KEY = TOK
    process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS = TOK_PREV
    const plan = sec.planKeyRotation()
    assert.equal(plan.needsRotation, true)
    assert.equal(plan.action, 'rotate-and-reencrypt')
    assert.ok(plan.steps.length > 0)
  })
  test('reencryptToken re-encrypts a previous-key payload with the current key', async () => {
    // Encrypt with the "previous" key by temporarily making it current.
    process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS = TOK_PREV
    process.env.TOKEN_ENCRYPTION_KEY = TOK_PREV
    const prevEnc = sec.encryptToken('rotate-me')
    const prevFp = createHash('sha256').update(Buffer.from(TOK_PREV, 'base64')).digest('hex').slice(0, 12)
    assert.equal(sec.tokenKeyLabel(prevEnc), prevFp)

    // Now simulate rotation: current = TOK, previous = TOK_PREV.
    process.env.TOKEN_ENCRYPTION_KEY = TOK
    process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS = TOK_PREV
    // The old payload decrypts with the previous key (via fingerprint lookup).
    assert.equal(sec.decryptToken(prevEnc), 'rotate-me')
    // reencrypt produces a current-keyed payload that decrypts correctly
    const reEnc = sec.reencryptToken(prevEnc)
    assert.ok(reEnc)
    const curFp = createHash('sha256').update(Buffer.from(TOK, 'base64')).digest('hex').slice(0, 12)
    assert.equal(sec.tokenKeyLabel(reEnc!), curFp)
    assert.equal(sec.decryptToken(reEnc!), 'rotate-me')
  })
  test('reencryptToken is a no-op for an already-current payload', () => {
    process.env.TOKEN_ENCRYPTION_KEY = TOK
    delete process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS
    const enc = sec.encryptToken('already-current')
    assert.equal(sec.reencryptToken(enc), enc)
  })
  test('rotateEncryptedTokens re-encrypts DB tokens with the current key', async () => {
    process.env.TOKEN_ENCRYPTION_KEY = TOK_PREV
    process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS = TOK_PREV
    const { getDb, findOrCreateGuest } = await import('../db.ts')
    getDb()
    findOrCreateGuest('rot-user')
    const { storeUserTokens } = await import('../providers/spotify.ts')
    // Store tokens encrypted with the "old" key (now current in this test).
    storeUserTokens('rot-user', 'access-1', 'refresh-1', 3600)

    // Rotate: set new current key, keep old as previous.
    process.env.TOKEN_ENCRYPTION_KEY = TOK
    process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS = TOK_PREV
    const { rotateEncryptedTokens } = await import('../providers/spotify.ts')
    const result = rotateEncryptedTokens()
    assert.equal(result.failed, 0)
    assert.ok(result.reencrypted >= 1, 'at least the rot-user token should be re-encrypted')

    // Verify the stored token is now current-keyed and decrypts correctly.
    const row = getDb().prepare('SELECT access_token_enc FROM spotify_tokens WHERE user_id=?').get('rot-user') as { access_token_enc: string }
    const curFp = createHash('sha256').update(Buffer.from(TOK, 'base64')).digest('hex').slice(0, 12)
    assert.equal(sec.tokenKeyLabel(row.access_token_enc), curFp)
    assert.equal(sec.decryptToken(row.access_token_enc), 'access-1')
  })
})

describe('PKCE state signing', () => {
  test('sign/verify round-trips and rejects tampering', () => {
    process.env.SESSION_SECRET = CREDS.SESSION_SECRET
    const signed = sec.signState('abc123')
    assert.equal(sec.verifyState(signed), 'abc123')
    assert.equal(sec.verifyState('abc123.tampered'), null)
    assert.equal(sec.verifyState('garbage'), null)
  })
})

describe('rate limiting', () => {
  test('blocks after the configured limit then refills', () => {
    const limiter = new sec.RateLimiter(3)
    for (let i = 0; i < 3; i++) {
      const r = limiter.check('ip-test')
      assert.equal(r.allowed, true, `request ${i + 1} should be allowed`)
    }
    const blocked = limiter.check('ip-test')
    assert.equal(blocked.allowed, false, '4th request should be blocked')
    assert.ok(blocked.retryAfter > 0)
    assert.equal(limiter.check('other-ip').allowed, true)
  })
})

describe('Spotify OAuth browser binding + PKCE', () => {
  test('creates a signed state with a session binding and a valid authorize URL', async () => {
    process.env.SESSION_SECRET = CREDS.SESSION_SECRET
    process.env.SPOTIFY_CLIENT_ID = 'test-spotify-id'
    process.env.SPOTIFY_REDIRECT_URI = 'http://localhost:3000/api/spotify/callback'
    const { createPkceChallenge, buildSpotifyAuthorizeUrl, verifyState, inspectState } = await import('../providers/spotify.ts')
    const { state, challenge, sessionBinding } = createPkceChallenge('test-user-123')
    assert.ok(verifyState(state), 'state should be a valid signed token')
    assert.ok(challenge.length > 0)
    assert.ok(sessionBinding.length > 0, 'session binding should be generated')
    const url = buildSpotifyAuthorizeUrl(state, challenge)
    assert.ok(url.startsWith('https://accounts.spotify.com/authorize?'))
    assert.ok(url.includes('code_challenge_method=S256'))
    assert.ok(url.includes('code_challenge='))
    assert.ok(!url.includes('code_verifier'), 'verifier must not be in the authorize URL')
    // inspectState validates the state + session binding without consuming it.
    const inspected = inspectState(state, sessionBinding)
    assert.ok(inspected, 'inspectState should accept a matching session binding')
    assert.equal(inspected!.userId, 'test-user-123')
  })

  test('inspectState rejects a mismatched session binding', async () => {
    process.env.SESSION_SECRET = CREDS.SESSION_SECRET
    const { createPkceChallenge, inspectState } = await import('../providers/spotify.ts')
    const { state } = createPkceChallenge('test-user-123')
    const wrongBinding = 'a-completely-different-binding-value'
    assert.equal(inspectState(state, wrongBinding), null, 'mismatched binding must be rejected')
  })

  test('exchangeSpotifyCode rejects a mismatched session binding', async () => {
    process.env.SESSION_SECRET = CREDS.SESSION_SECRET
    const { createPkceChallenge, exchangeSpotifyCode } = await import('../providers/spotify.ts')
    const { state } = createPkceChallenge('test-user-123')
    await assert.rejects(
      () => exchangeSpotifyCode('fake-code', state, 'wrong-binding'),
      /session binding mismatch/
    )
  })

  test('exchangeSpotifyCode rejects a reused (already-consumed) state', async () => {
    process.env.SESSION_SECRET = CREDS.SESSION_SECRET
    const { createPkceChallenge, exchangeSpotifyCode } = await import('../providers/spotify.ts')
    const { state, sessionBinding } = createPkceChallenge('test-user-123')
    // First call consumes the state (will fail at the network step, but the
    // PKCE entry is removed).
    await assert.rejects(() => exchangeSpotifyCode('code1', state, sessionBinding))
    // Second call with the same state must be rejected as already used.
    await assert.rejects(
      () => exchangeSpotifyCode('code2', state, sessionBinding),
      /invalid, expired or already used/
    )
  })
})

describe('Spotify disconnect / logout', () => {
  test('disconnectSpotify removes only the target user tokens', async () => {
    process.env.TOKEN_ENCRYPTION_KEY = TOK
    process.env.SPOTIFY_CLIENT_ID = 'test-spotify-id'
    process.env.SPOTIFY_CLIENT_SECRET = 'test-spotify-secret'
    const { getDb, findOrCreateGuest } = await import('../db.ts')
    const { storeUserTokens, disconnectSpotify } = await import('../providers/spotify.ts')
    getDb()
    findOrCreateGuest('user-A')
    findOrCreateGuest('user-B')
    storeUserTokens('user-A', 'access-A', 'refresh-A', 3600)
    storeUserTokens('user-B', 'access-B', 'refresh-B', 3600)

    // Disconnect user-A. Revoke will fail (no real network) but tokens are removed.
    const result = await disconnectSpotify('user-A')
    assert.equal(result.removed, true, 'user-A tokens should be removed')

    // user-A has no tokens; user-B's tokens are unaffected.
    const aRow = getDb().prepare('SELECT * FROM spotify_tokens WHERE user_id=?').get('user-A')
    const bRow = getDb().prepare('SELECT * FROM spotify_tokens WHERE user_id=?').get('user-B')
    assert.equal(aRow, undefined, 'user-A tokens must be deleted')
    assert.ok(bRow, 'user-B tokens must be preserved')
    assert.equal(sec.decryptToken((bRow as { access_token_enc: string }).access_token_enc), 'access-B')
  })

  test('disconnectSpotify on a user with no tokens is a safe no-op', async () => {
    process.env.TOKEN_ENCRYPTION_KEY = TOK
    const { getDb, findOrCreateGuest } = await import('../db.ts')
    const { disconnectSpotify } = await import('../providers/spotify.ts')
    getDb()
    findOrCreateGuest('user-none')
    const result = await disconnectSpotify('user-none')
    assert.equal(result.removed, false)
    assert.equal(result.revoked, false)
  })
})
