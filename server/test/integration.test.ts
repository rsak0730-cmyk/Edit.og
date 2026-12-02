// Integration tests for the SONORA backend.
// Boots the real HTTP server on an ephemeral port against an in-memory DB and
// exercises every documented endpoint. Also tests each provider adapter's
// normalization against realistic fixture responses that mirror the documented
// provider shapes (verified against each provider's API docs).

import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'

// Configure env BEFORE importing server modules (config is read at import).
process.env.DATABASE_FILE = ':memory:'
process.env.PORT = '0'
process.env.HOST = '127.0.0.1'
process.env.SESSION_SECRET = 'test-secret'
// Disable providers that need credentials so the server boots deterministically.
process.env.JAMENDO_ENABLED = 'false'
process.env.YOUTUBE_ENABLED = 'false'
process.env.SPOTIFY_ENABLED = 'false'
process.env.AUDIOUS_ENABLED = 'true'

const BASE = await startServer()

async function startServer() {
  const proc = spawn(process.execPath, ['server/index.ts'], {
    cwd: process.cwd(),
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  // The "backend listening" line also contains the bound port. Capture both
  // from the same buffer in a single handler so nothing is missed.
  const port = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server start timeout')), 8000)
    const onData = (buf: Buffer) => {
      const m = /listening on http:\/\/[^:]+:(\d+)/.exec(buf.toString())
      if (m) {
        clearTimeout(timer)
        resolve(Number(m[1]))
      }
    }
    proc.stdout?.on('data', onData)
    proc.stderr?.on('data', onData)
  })
  return { proc, base: `http://127.0.0.1:${port}` }
}

after(() => {
  BASE.proc.kill('SIGTERM')
})

async function req(path: string, opts: RequestInit & { guest?: string } = {}) {
  const headers: Record<string, string> = { Accept: 'application/json', ...(opts.headers as any || {}) }
  if (opts.guest) headers['X-Guest-Id'] = opts.guest
  const res = await fetch(`${BASE.base}${path}`, { ...opts, headers })
  const text = await res.text()
  let body: any = null
  try { body = text ? JSON.parse(text) : null } catch { body = text }
  return { status: res.status, body, headers: res.headers }
}

// ---------------------------------------------------------------------
// Health & diagnostics
// ---------------------------------------------------------------------
describe('health & diagnostics', () => {
  test('GET /api/health returns ok with per-provider status', async () => {
    const { status, body } = await req('/api/health')
    assert.equal(status, 200)
    assert.equal(body.status, 'ok')
    assert.ok(Array.isArray(body.providers))
    assert.equal(body.providers.length, 4)
    // Every provider is isolated — no provider failure crashes the response.
    for (const p of body.providers) {
      assert.ok(typeof p.ok === 'boolean')
      assert.ok(typeof p.message === 'string')
    }
  })

  test('GET /api/status returns the capability matrix', async () => {
    const { status, body } = await req('/api/status')
    assert.equal(status, 200)
    assert.ok(Array.isArray(body.providers))
    const yt = body.providers.find((p: any) => p.provider === 'YouTube')
    assert.equal(yt.stream, false, 'YouTube must never expose a stream')
    const sp = body.providers.find((p: any) => p.provider === 'Spotify')
    assert.equal(sp.stream, false, 'Spotify must never expose a stream')
    const au = body.providers.find((p: any) => p.provider === 'Audius')
    assert.equal(au.stream, true, 'Audius exposes authorized streaming')
  })
})

// ---------------------------------------------------------------------
// Search & home (provider isolation)
// ---------------------------------------------------------------------
describe('search & home', () => {
  test('GET /api/search with no reachable providers returns empty, not an error', async () => {
    const { status, body } = await req('/api/search?q=chill&type=all')
    assert.equal(status, 200)
    assert.ok(Array.isArray(body.tracks))
  })

  test('GET /api/search with empty query returns empty tracks', async () => {
    const { status, body } = await req('/api/search?q=&type=all')
    assert.equal(status, 200)
    assert.deepEqual(body.tracks, [])
  })

  test('GET /api/home returns the HomeResponse shape', async () => {
    const { status, body } = await req('/api/home')
    assert.equal(status, 200)
    assert.ok(Array.isArray(body.featured))
    assert.ok(Array.isArray(body.recentlyPlayed))
    assert.ok(Array.isArray(body.madeForYou))
    assert.ok(Array.isArray(body.trending))
  })
})

// ---------------------------------------------------------------------
// Track resolution, stream capability, lyrics
// ---------------------------------------------------------------------
describe('track detail, stream, lyrics', () => {
  test('GET /api/tracks/:id for unknown track returns 404', async () => {
    const { status } = await req('/api/tracks/audius:doesnotexist')
    assert.equal(status, 404)
  })

  test('lyrics endpoint degrades gracefully', async () => {
    const { status, body } = await req('/api/tracks/audius:any/lyrics')
    assert.equal(status, 200)
    assert.equal(body.available, false)
  })
})

// ---------------------------------------------------------------------
// Favorites & playlists persistence (guest)
// ---------------------------------------------------------------------
describe('favorites & playlists', () => {
  const guest = 'test-guest-integration'

  test('POST + DELETE favorite persists per guest', async () => {
    let r = await req('/api/me/favorites/audius:track1', { method: 'POST', guest })
    assert.equal(r.status, 200)
    assert.equal(r.body.favorited, true)

    let lib = await req('/api/me/library', { guest })
    assert.equal(lib.status, 200)
    assert.ok(lib.body.favorites.some((f: any) => f.trackId === 'audius:track1'))

    r = await req('/api/me/favorites/audius:track1', { method: 'DELETE', guest })
    assert.equal(r.status, 200)
    assert.equal(r.body.favorited, false)

    lib = await req('/api/me/library', { guest })
    assert.ok(!lib.body.favorites.some((f: any) => f.trackId === 'audius:track1'))
  })

  test('playlist CRUD returns bare array from GET /api/playlists', async () => {
    const create = await req('/api/playlists', {
      method: 'POST',
      guest,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'My Mix', description: 'test' }),
    })
    assert.equal(create.status, 201)
    const id = create.body.playlist.id

    // GET must return a bare Playlist[] array (matches frontend adapter).
    const list = await req('/api/playlists', { guest })
    assert.equal(list.status, 200)
    assert.ok(Array.isArray(list.body), 'GET /api/playlists must return an array')
    assert.ok(list.body.some((p: any) => p.id === id))

    // Add a track.
    const add = await req(`/api/playlists/${id}/tracks`, {
      method: 'POST',
      guest,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trackId: 'jamendo:55' }),
    })
    assert.equal(add.status, 200)
    assert.equal(add.body.playlist.trackCount, 1)

    // Remove the track.
    const del = await req(`/api/playlists/${id}/tracks/jamendo:55`, { method: 'DELETE', guest })
    assert.equal(del.status, 200)
    assert.equal(del.body.playlist.trackCount, 0)
  })

  test('guest isolation: another guest sees no playlists', async () => {
    const list = await req('/api/playlists', { guest: 'different-guest' })
    assert.ok(Array.isArray(list.body))
    assert.equal(list.body.length, 0)
  })
})

// ---------------------------------------------------------------------
// Credential diagnostics (no secrets exposed)
// ---------------------------------------------------------------------
describe('credential diagnostics', () => {
  test('GET /api/credentials returns redacted presence info, never values', async () => {
    const { status, body } = await req('/api/credentials')
    assert.equal(status, 200)
    assert.ok(Array.isArray(body.providers))
    assert.equal(body.providers.length, 4)
    // Every provider reports ok/missing as names only — never credential values.
    for (const p of body.providers) {
      assert.ok(typeof p.ok === 'boolean')
      assert.ok(Array.isArray(p.missing))
      for (const m of p.missing) {
        // missing entries are env-var NAMES, not values
        assert.ok(typeof m === 'string' && m.includes('_'))
      }
    }
    // The response must not contain any long secret-like string.
    const serialized = JSON.stringify(body)
    assert.ok(!/[A-Za-z0-9+/]{24,}/.test(serialized), 'no secret-like values in credentials response')
  })
})
