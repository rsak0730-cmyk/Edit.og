// Spotify provider adapter — metadata & optional account integration ONLY.
// Spotify's Web API does NOT provide unrestricted in-app streaming. We never
// imply playback: tracks are playable:false with an externalUrl that opens the
// official Spotify Web Player. We do not bypass Premium or any Spotify restriction.
//
// Flows implemented:
//  - Client Credentials (server-to-server) for catalogue search/metadata.
//  - Authorization Code + PKCE for optional user account sync (top tracks).
//    PKCE verifier is kept server-side; tokens are encrypted at rest.

import { randomBytes, createHash } from 'node:crypto'
import { config } from '../config.ts'
import { buildUrl, fetchJson } from '../fetch.ts'
import { encryptToken, decryptToken, reencryptToken, signState, verifyState } from '../security.ts'
import { getDb } from '../db.ts'
import type { NormalizedTrack, ProviderAdapter } from './types.ts'

const API_BASE = 'https://api.spotify.com/v1'
const TOKEN_URL = 'https://accounts.spotify.com/api/token'
const AUTHORIZE_URL = 'https://accounts.spotify.com/authorize'

function redirectUri(): string {
  return config.spotify.redirectUri || `${config.publicBaseUrl}/api/spotify/callback`
}

// --- Token cache (client credentials) ----------------------------------
let tokenCache: { token: string; expiresAt: number } | null = null

async function getClientToken(): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt) return tokenCache.token
  const auth = Buffer.from(`${config.spotify.clientId}:${config.spotify.clientSecret}`).toString('base64')
  const body = new URLSearchParams({ grant_type: 'client_credentials' })
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
    signal: AbortSignal.timeout(config.outboundTimeoutMs),
  })
  if (!res.ok) throw new Error(`Spotify token failed (${res.status})`)
  const data = (await res.json()) as { access_token: string; expires_in: number }
  tokenCache = { token: data.access_token, expiresAt: Date.now() + (data.expires_in - 60) * 1000 }
  return data.access_token
}

// --- User token storage (encrypted at rest) + refresh ------------------
type UserTokens = { accessToken: string; refreshToken: string; expiresAt: number }

export function storeUserTokens(userId: string, access: string, refresh: string, expiresIn: number): void {
  const d = getDb()
  d.prepare(
    `INSERT INTO spotify_tokens (user_id, access_token_enc, refresh_token_enc, expires_at, scope)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       access_token_enc = excluded.access_token_enc,
       refresh_token_enc = excluded.refresh_token_enc,
       expires_at = excluded.expires_at,
       scope = excluded.scope,
       updated_at = datetime('now')`
  ).run(userId, encryptToken(access), encryptToken(refresh), Date.now() + expiresIn * 1000, config.spotify.scope)
}

function loadUserTokens(userId: string): UserTokens | null {
  const d = getDb()
  const row = d.prepare('SELECT * FROM spotify_tokens WHERE user_id = ?').get(userId) as
    | { access_token_enc: string; refresh_token_enc: string; expires_at: number }
    | undefined
  if (!row) return null
  return {
    accessToken: decryptToken(row.access_token_enc),
    refreshToken: decryptToken(row.refresh_token_enc),
    expiresAt: row.expires_at,
  }
}

export async function refreshUserToken(userId: string): Promise<string | null> {
  const tokens = loadUserTokens(userId)
  if (!tokens) return null
  // Refresh 60s before expiry.
  if (Date.now() < tokens.expiresAt - 60_000) return tokens.accessToken
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tokens.refreshToken,
      client_id: config.spotify.clientId,
    }),
    signal: AbortSignal.timeout(config.outboundTimeoutMs),
  })
  if (!res.ok) throw new Error(`Spotify token refresh failed (${res.status})`)
  const data = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number }
  storeUserTokens(userId, data.access_token, data.refresh_token || tokens.refreshToken, data.expires_in)
  return data.access_token
}

// --- PKCE helpers (verifier kept server-side) --------------------------
function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

// Short-lived in-memory store for PKCE verifiers, keyed by signed state.
// Each entry carries the userId AND a hash of the browser session-binding
// cookie, so the callback can verify the flow belongs to the same browser
// session that initiated it (rejects mismatched/tampered callbacks).
type PkceEntry = { verifier: string; userId: string; sessionBindingHash: string; expiresAt: number }
const pkceStore = new Map<string, PkceEntry>()

function storeVerifier(state: string, entry: PkceEntry): void {
  pkceStore.set(state, entry)
}

// One-time take: removes the entry so a reused state is rejected, and checks
// expiry. Returns null for unknown/expired/already-used states.
function takeVerifier(state: string): PkceEntry | null {
  const entry = pkceStore.get(state)
  if (!entry) return null
  pkceStore.delete(state)
  if (Date.now() > entry.expiresAt) return null
  return entry
}

// Hash a session-binding cookie value for binding into the signed state.
function sessionBindingHash(binding: string): string {
  return createHash('sha256').update(binding).digest('hex')
}

// state payload = "<userId>:<nonce>:<sessionBindingHash>"; the whole payload is
// HMAC-signed, so the userId + browser-session binding is tamper-proof.
// Returns the state plus the raw session binding (for the route to set as a
// cookie) and the challenge.
export function createPkceChallenge(userId: string): {
  state: string
  challenge: string
  sessionBinding: string
} {
  const verifier = base64url(randomBytes(32))
  const challenge = base64url(createHash('sha256').update(verifier).digest())
  const nonce = base64url(randomBytes(16))
  const sessionBinding = base64url(randomBytes(32))
  const payload = `${userId}:${nonce}:${sessionBindingHash(sessionBinding)}`
  const signed = signState(payload)
  storeVerifier(signed, {
    verifier,
    userId,
    sessionBindingHash: sessionBindingHash(sessionBinding),
    expiresAt: Date.now() + 10 * 60 * 1000,
  })
  return { state: signed, challenge, sessionBinding }
}

// Verify a state payload WITHOUT consuming it (for pre-validation).
// Returns the parsed parts or null if invalid/expired/mismatched-binding.
export function inspectState(
  state: string,
  sessionBinding?: string
): { userId: string; sessionBindingHash: string } | null {
  const entry = pkceStore.get(state)
  if (!entry || Date.now() > entry.expiresAt) return null
  const verified = verifyState(state)
  if (!verified) return null
  const [userId, , bindingHash] = verified.split(':')
  if (!userId || !bindingHash) return null
  // If a session binding cookie is supplied, it must match the bound hash.
  if (sessionBinding && sessionBindingHash(sessionBinding) !== bindingHash) return null
  return { userId, sessionBindingHash: bindingHash }
}

export function buildSpotifyAuthorizeUrl(state: string, challenge: string): string {
  const params = new URLSearchParams({
    client_id: config.spotify.clientId,
    response_type: 'code',
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
    scope: config.spotify.scope, // minimum required permissions
  })
  return `${AUTHORIZE_URL}?${params.toString()}`
}

export async function exchangeSpotifyCode(
  code: string,
  state: string,
  sessionBinding?: string
): Promise<{ accessToken: string; refreshToken: string; expiresIn: number; userId: string }> {
  const entry = takeVerifier(state)
  if (!entry) throw new Error('PKCE state invalid, expired or already used')
  // Reject mismatched browser-session binding (cookie present but does not match
  // the binding recorded when the flow was initiated).
  if (sessionBinding && entry.sessionBindingHash !== sessionBindingHash(sessionBinding)) {
    throw new Error('OAuth session binding mismatch')
  }
  const { verifier, userId } = entry
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri(),
      client_id: config.spotify.clientId,
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(config.outboundTimeoutMs),
  })
  if (!res.ok) throw new Error(`Spotify code exchange failed (${res.status})`)
  const data = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number }
  if (!data.refresh_token) throw new Error('Spotify did not return a refresh token')
  return { accessToken: data.access_token, refreshToken: data.refresh_token, expiresIn: data.expires_in, userId }
}

// --- Disconnect / logout -----------------------------------------------
// Revoke the user's Spotify tokens (where Spotify supports it) and delete the
// encrypted tokens from the DB. Scoped strictly to the given userId so another
// user's tokens are never affected.
export async function disconnectSpotify(userId: string): Promise<{ revoked: boolean; removed: boolean }> {
  const tokens = loadUserTokens(userId)
  let revoked = false
  // Revoke the access token (and refresh token) via Spotify's revoke endpoint.
  // Best-effort: a failed revoke still removes the tokens from our DB.
  if (tokens) {
    try {
      await revokeSpotifyToken(tokens.accessToken)
      if (tokens.refreshToken && tokens.refreshToken !== tokens.accessToken) {
        await revokeSpotifyToken(tokens.refreshToken)
      }
      revoked = true
    } catch {
      // Revoke may fail if the token is already expired/invalid — still remove.
    }
  }
  const d = getDb()
  const info = d.prepare('DELETE FROM spotify_tokens WHERE user_id = ?').run(userId)
  return { revoked, removed: info.changes > 0 }
}

async function revokeSpotifyToken(token: string): Promise<void> {
  if (!token) return
  const body = new URLSearchParams({ token, token_type_hint: 'access_token' })
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(config.outboundTimeoutMs),
  })
  if (!res.ok) throw new Error(`Spotify token revoke failed (${res.status})`)
}

// --- Encrypted token key rotation -------------------------------------
// Re-encrypt every stored token with the current encryption key. Tokens already
// encrypted with the current key are skipped. Called after rotating
// TOKEN_ENCRYPTION_KEY (with the old key still in TOKEN_ENCRYPTION_KEY_PREVIOUS
// so the old payloads can be decrypted).
export function rotateEncryptedTokens(): { scanned: number; reencrypted: number; failed: number } {
  const d = getDb()
  const rows = d.prepare('SELECT user_id, access_token_enc, refresh_token_enc FROM spotify_tokens').all() as {
    user_id: string
    access_token_enc: string
    refresh_token_enc: string
  }[]
  const upd = d.prepare(`UPDATE spotify_tokens SET access_token_enc = ?, refresh_token_enc = ?, updated_at = datetime('now') WHERE user_id = ?`)
  let reencrypted = 0
  let failed = 0
  for (const row of rows) {
    const a = reencryptToken(row.access_token_enc)
    const r = reencryptToken(row.refresh_token_enc)
    if (!a || !r) { failed++; continue }
    upd.run(a, r, row.user_id)
    reencrypted++
  }
  return { scanned: rows.length, reencrypted, failed }
}

type SpotifyTrack = {
  id: string
  name: string
  duration_ms: number
  artists: { name: string; id: string }[]
  album?: { name?: string; images?: { url: string }[] }
  external_urls?: { spotify?: string }
  preview_url?: string | null
  explicit?: boolean
}

function toNormalized(t: SpotifyTrack): NormalizedTrack {
  return {
    id: `spotify:${t.id}`,
    providerTrackId: t.id,
    title: t.name,
    artist: t.artists?.[0]?.name || 'Unknown artist',
    providerArtistId: t.artists?.[0]?.id,
    album: t.album?.name || undefined,
    artwork: t.album?.images?.[0]?.url || '',
    duration: Math.round((t.duration_ms || 0) / 1000),
    provider: 'Spotify',
    // Spotify API does not authorize full in-app streaming.
    externalUrl: t.external_urls?.spotify || `${config.spotify.webPlayerBase}/track/${t.id}`,
    playable: false,
    explicit: t.explicit,
    mood: undefined,
  }
}

export const spotifyAdapter: ProviderAdapter = {
  name: 'Spotify',
  enabled: config.spotify.enabled,
  capability: {
    search: true,
    stream: false, // Spotify API does not authorize unrestricted streaming
    metadata: true,
    lyrics: false,
    externalPlayer: true,
    notes: 'Catalogue metadata & optional account sync only. Opens the official Spotify Web Player; no unrestricted playback.',
  },

  async check() {
    if (!config.spotify.enabled) return { ok: false, message: 'Spotify disabled by configuration' }
    if (!config.spotify.clientId || !config.spotify.clientSecret)
      return { ok: false, message: 'Spotify client credentials not configured' }
    try {
      await getClientToken()
      const oauth = config.spotify.oauthEnabled && config.spotify.redirectUri
        ? ', account sync ready'
        : ', account sync not configured'
      return { ok: true, message: `Spotify reachable (metadata mode${oauth})` }
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : 'Spotify unreachable' }
    }
  },

  async search(query) {
    if (!config.spotify.enabled || !config.spotify.clientId || !config.spotify.clientSecret) return []
    const token = await getClientToken()
    const data = await fetchJson<{ tracks?: { items?: SpotifyTrack[] } }>(
      buildUrl(`${API_BASE}/search`, { q: query, type: 'track', limit: 20, market: 'US' }),
      { headers: { Authorization: `Bearer ${token}` } }
    )
    return (data?.tracks?.items || []).map(toNormalized)
  },

  async resolve(trackId) {
    if (!config.spotify.clientSecret) return null
    const id = trackId.replace(/^spotify:/, '')
    const token = await getClientToken()
    const data = await fetchJson<{ id?: string } & SpotifyTrack>(
      buildUrl(`${API_BASE}/tracks/${id}`, { market: 'US' }),
      { headers: { Authorization: `Bearer ${token}` } }
    )
    return data?.id ? toNormalized(data) : null
  },
}

export { verifyState }
