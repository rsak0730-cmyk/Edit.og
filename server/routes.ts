// API routes — exactly the endpoints specified in docs/ARENA_HANDOFF.md.
// All provider secrets are server-side; the browser only ever sees normalized,
// license-compliant metadata and authorized playback URLs.

import { randomUUID } from 'node:crypto'
import { Router, json, errorResponse, redirect, setCookie, parseCookies } from './http.ts'
import { getDb } from './db.ts'
import { resolveUser, issueSession, newGuestId } from './auth.ts'
import {
  aggregateSearch,
  resolveTrack,
  resolveStreamUrl,
  buildHome,
  getLyrics,
} from './engine.ts'
import { capabilityMatrix, providerList } from './providers/registry.ts'
import {
  createPkceChallenge,
  buildSpotifyAuthorizeUrl,
  exchangeSpotifyCode,
  storeUserTokens,
  refreshUserToken,
  disconnectSpotify,
  verifyState,
} from './providers/spotify.ts'
import { validateCredentials } from './security.ts'
import { config } from './config.ts'

export function buildRouter(): Router {
  const r = new Router()

  // --- Health & diagnostics -------------------------------------------
  r.get('/api/health', async () => {
    const checks = await Promise.all(
      providerList.map(async (p) => {
        try {
          return { provider: p.name, ...(await p.check()) }
        } catch {
          return { provider: p.name, ok: false, message: 'check error' }
        }
      })
    )
    return json({
      status: 'ok',
      providers: checks,
      time: new Date().toISOString(),
    })
  })

  r.get('/api/status', async () => {
    const checks = await Promise.all(
      providerList.map(async (p) => {
        try {
          return { provider: p.name, ...(await p.check()) }
        } catch {
          return { provider: p.name, ok: false, message: 'check error' }
        }
      })
    )
    return json({ providers: capabilityMatrix(), live: checks })
  })

  // Credential diagnostics — reports presence/absence WITHOUT any secret values.
  r.get('/api/credentials', async () => {
    const reports = validateCredentials().map((rp) => ({
      provider: rp.provider,
      enabled: rp.enabled,
      ok: rp.ok,
      missing: rp.missing,
      message: rp.message,
    }))
    return json({
      sessionSecret: config.isProd && !config.sessionSecret ? 'missing' : config.sessionSecret ? 'set' : 'dev-default',
      database: config.databaseUrl ? 'set' : 'default',
      providers: reports,
    })
  })

  // --- Guest session --------------------------------------------------
  r.post('/api/auth/guest', async () => {
    const id = newGuestId()
    return json({ guestId: id, token: id })
  })

  // --- Spotify OAuth (Authorization Code + PKCE) ----------------------
  // Initiates account sync. The PKCE verifier is kept server-side; only the
  // authorize URL is returned to the browser. A short-lived HttpOnly
  // session-binding cookie is set so the callback can verify the flow belongs
  // to the same browser session. Requires SPOTIFY_OAUTH_ENABLED.
  r.get('/api/spotify/authorize', async (req) => {
    if (!config.spotify.oauthEnabled)
      return errorResponse(400, 'Spotify account sync is not enabled', 'OAUTH_DISABLED')
    if (!config.spotify.clientId) return errorResponse(400, 'Spotify client id not configured', 'NOT_CONFIGURED')
    if (!config.spotify.redirectUri)
      return errorResponse(400, 'SPOTIFY_REDIRECT_URI not configured', 'NOT_CONFIGURED')
    // Resolve the initiating user; the userId + session binding are bound into
    // the signed PKCE state so the callback can bind tokens to the right user
    // and verify browser-session continuity.
    const initiatingUser = resolveUser(req.headers)
    const { state, challenge, sessionBinding } = createPkceChallenge(initiatingUser.id)
    const url = buildSpotifyAuthorizeUrl(state, challenge)
    // Set the session-binding cookie (HttpOnly, 10 min — same TTL as the state).
    const cookieResp = setCookie('sonora_oauth_bind', sessionBinding, 600)
    // Only the state (signed) and the URL are exposed — never the verifier or
    // the raw session binding.
    return {
      status: 200,
      body: { authorizeUrl: url, state },
      headers: { ...cookieResp.headers },
    }
  })

  // Spotify redirects here with ?code=&state=. Validates state, session-binding
  // cookie and PKCE, exchanges server-side, persists encrypted tokens, then
  // redirects to the frontend with a success flag.
  r.get('/api/spotify/callback', async (req) => {
    if (!config.spotify.oauthEnabled)
      return errorResponse(400, 'Spotify account sync is not enabled', 'OAUTH_DISABLED')
    const code = req.query.get('code') || ''
    const state = req.query.get('state') || ''
    // Read the session-binding cookie to verify browser-session continuity.
    const cookies = parseCookies(req.headers)
    const sessionBinding = cookies['sonora_oauth_bind']
    const verified = verifyState(state)
    if (!code || !verified) return errorResponse(400, 'Invalid OAuth state', 'BAD_STATE')
    try {
      // exchangeSpotifyCode consumes the PKCE entry (one-time use) and verifies
      // the session binding against the value recorded at authorize time.
      const tokens = await exchangeSpotifyCode(code, state, sessionBinding)
      storeUserTokens(tokens.userId, tokens.accessToken, tokens.refreshToken, tokens.expiresIn)
      const frontend = `${config.publicBaseUrl}/`
      // Clear the session-binding cookie after a successful exchange.
      const cleared = setCookie('sonora_oauth_bind', '', 0)
      return { status: 302, body: null, headers: { Location: `${frontend}?spotify=linked`, ...cleared.headers } }
    } catch (e) {
      console.error('[spotify] OAuth callback failed:', e instanceof Error ? e.message : e)
      const frontend = `${config.publicBaseUrl}/`
      const cleared = setCookie('sonora_oauth_bind', '', 0)
      return { status: 302, body: null, headers: { Location: `${frontend}?spotify=error`, ...cleared.headers } }
    }
  })

  // Disconnect / logout Spotify account sync for the current user.
  // Revokes tokens at Spotify (best-effort), deletes encrypted tokens, and
  // clears the session-binding cookie. Scoped to the resolved user only.
  r.delete('/api/me/spotify', async (req) => {
    if (!config.spotify.oauthEnabled)
      return errorResponse(400, 'Spotify account sync is not enabled', 'OAUTH_DISABLED')
    const user = resolveUser(req.headers)
    const result = await disconnectSpotify(user.id)
    const cleared = setCookie('sonora_oauth_bind', '', 0)
    return { status: 200, body: { ok: true, disconnected: true, ...result }, headers: { ...cleared.headers } }
  })

  // Account sync status + top tracks for the linked Spotify account.
  r.get('/api/me/spotify', async (req) => {
    if (!config.spotify.oauthEnabled)
      return errorResponse(400, 'Spotify account sync is not enabled', 'OAUTH_DISABLED')
    const user = resolveUser(req.headers)
    const token = await refreshUserToken(user.id)
    if (!token) return json({ linked: false })
    const data = await fetch('https://api.spotify.com/v1/me/top/tracks?limit=10', {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(config.outboundTimeoutMs),
    })
    if (!data.ok) return json({ linked: true, topTracks: [] })
    const body = (await data.json()) as { items?: any[] }
    return json({
      linked: true,
      topTracks: (body.items || []).map((t) => ({
        id: `spotify:${t.id}`,
        title: t.name,
        artist: t.artists?.[0]?.name,
        artwork: t.album?.images?.[0]?.url,
      })),
    })
  })

  // --- Home ----------------------------------------------------------
  r.get('/api/home', async (req) => {
    const user = resolveUser(req.headers)
    const home = await buildHome(user.id)
    return json(home)
  })

  // --- Search --------------------------------------------------------
  r.get('/api/search', async (req) => {
    const q = (req.query.get('q') || '').trim()
    const type = (req.query.get('type') || 'all') as 'all' | 'tracks' | 'artists' | 'albums'
    if (!q) return json({ tracks: [] })
    const tracks = await aggregateSearch(q, type)
    return json({ tracks })
  })

  // --- Track detail -------------------------------------------------
  r.get('/api/tracks/:id', async (req) => {
    const track = await resolveTrack(req.params.id)
    if (!track) return errorResponse(404, 'Track not found', 'NOT_FOUND')
    return json({ track })
  })

  // --- Stream (authorized redirect only) -----------------------------
  r.get('/api/tracks/:id/stream', async (req) => {
    const track = await resolveTrack(req.params.id)
    if (!track) return errorResponse(404, 'Track not found', 'NOT_FOUND')
    const url = resolveStreamUrl(track)
    if (!url) {
      // No authorized direct stream for this provider.
      return errorResponse(403, `${track.provider} does not permit direct streaming via SONORA`, 'NOT_STREAMABLE')
    }
    // 302 redirect to the provider's authorized playback URL — we never
    // proxy or download the audio ourselves.
    return redirect(url)
  })

  // --- Lyrics -------------------------------------------------------
  r.get('/api/tracks/:id/lyrics', async (req) => {
    const lyrics = getLyrics(req.params.id)
    return json(lyrics)
  })

  // --- Playlists ----------------------------------------------------
  // NOTE: the frontend adapter (musicApi.playlists) expects a bare Playlist[]
  // array, so we return the list directly rather than a wrapped object.
  r.get('/api/playlists', async (req) => {
    const user = resolveUser(req.headers)
    return json(listPlaylists(user.id))
  })

  r.post('/api/playlists', async (req) => {
    const user = resolveUser(req.headers)
    const name = String(req.body?.name || '').trim()
    if (!name) return errorResponse(400, 'Playlist name required', 'BAD_REQUEST')
    const id = randomUUID()
    getDb()
      .prepare('INSERT INTO playlists (id, user_id, name, description, artwork) VALUES (?,?,?,?,?)')
      .run(id, user.id, name, String(req.body?.description || '').slice(0, 280) || null, String(req.body?.artwork || '') || null)
    return json({ playlist: { id, name, description: req.body?.description, artwork: req.body?.artwork, trackCount: 0, tracks: [] } }, 201)
  })

  r.post('/api/playlists/:id/tracks', async (req) => {
    const user = resolveUser(req.headers)
    const playlist = getPlaylistForUser(user.id, req.params.id)
    if (!playlist) return errorResponse(404, 'Playlist not found', 'NOT_FOUND')
    const trackId = String(req.body?.trackId || '').trim()
    if (!trackId) return errorResponse(400, 'trackId required', 'BAD_REQUEST')
    const db = getDb()
    const existing = db
      .prepare('SELECT 1 FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?')
      .get(playlist.id, trackId)
    if (!existing) {
      const pos = (db.prepare('SELECT COUNT(*) AS c FROM playlist_tracks WHERE playlist_id = ?').get(playlist.id) as { c: number }).c
      db.prepare('INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (?,?,?)').run(playlist.id, trackId, pos)
    }
    return json({ ok: true, trackId, playlist: fullPlaylist(user.id, playlist.id) })
  })

  r.delete('/api/playlists/:id/tracks/:trackId', async (req) => {
    const user = resolveUser(req.headers)
    const playlist = getPlaylistForUser(user.id, req.params.id)
    if (!playlist) return errorResponse(404, 'Playlist not found', 'NOT_FOUND')
    getDb()
      .prepare('DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?')
      .run(playlist.id, req.params.trackId)
    return json({ ok: true, playlist: fullPlaylist(user.id, playlist.id) })
  })

  // --- Favorites & library ------------------------------------------
  r.get('/api/me/library', async (req) => {
    const user = resolveUser(req.headers)
    return json({ favorites: listFavorites(user.id), playlists: listPlaylists(user.id) })
  })

  r.post('/api/me/favorites/:trackId', async (req) => {
    const user = resolveUser(req.headers)
    const trackId = req.params.trackId
    getDb().prepare('INSERT OR IGNORE INTO favorites (user_id, track_id) VALUES (?,?)').run(user.id, trackId)
    return json({ ok: true, favorited: true, trackId })
  })

  r.delete('/api/me/favorites/:trackId', async (req) => {
    const user = resolveUser(req.headers)
    getDb().prepare('DELETE FROM favorites WHERE user_id = ? AND track_id = ?').run(user.id, req.params.trackId)
    return json({ ok: true, favorited: false, trackId: req.params.trackId })
  })

  // --- Recently played (internal, used to populate home) -------------
  r.post('/api/me/recent/:trackId', async (req) => {
    const user = resolveUser(req.headers)
    getDb()
      .prepare("INSERT OR REPLACE INTO recent_plays (user_id, track_id, played_at) VALUES (?,?, datetime('now'))")
      .run(user.id, req.params.trackId)
    return json({ ok: true })
  })

  return r
}

// --- DB query helpers ---------------------------------------------------

function listPlaylists(userId: string) {
  const db = getDb()
  const rows = db
    .prepare('SELECT * FROM playlists WHERE user_id = ? AND is_system = 0 ORDER BY position, created_at DESC')
    .all(userId) as any[]
  return rows.map((p) => {
    const c = db.prepare('SELECT COUNT(*) AS c FROM playlist_tracks WHERE playlist_id = ?').get(p.id) as { c: number }
    return {
      id: p.id,
      name: p.name,
      description: p.description || undefined,
      artwork: p.artwork || '',
      trackCount: c.c,
    }
  })
}

function getPlaylistForUser(userId: string, playlistId: string) {
  return getDb()
    .prepare('SELECT * FROM playlists WHERE id = ? AND user_id = ?')
    .get(playlistId, userId) as { id: string; user_id: string; name: string } | undefined
}

function fullPlaylist(userId: string, playlistId: string) {
  const db = getDb()
  const p = db.prepare('SELECT * FROM playlists WHERE id = ?').get(playlistId) as any
  const trackRows = db
    .prepare('SELECT track_id FROM playlist_tracks WHERE playlist_id = ? ORDER BY position')
    .all(playlistId) as { track_id: string }[]
  return {
    id: p.id,
    name: p.name,
    description: p.description || undefined,
    artwork: p.artwork || '',
    trackCount: trackRows.length,
    tracks: trackRows.map((t) => ({ id: t.track_id, trackId: t.track_id })),
  }
}

function listFavorites(userId: string) {
  const db = getDb()
  const rows = db
    .prepare('SELECT track_id FROM favorites WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId) as { track_id: string }[]
  return rows.map((r) => ({ id: r.track_id, trackId: r.track_id }))
}
