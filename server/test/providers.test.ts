// Provider adapter normalization tests.
// Each provider's adapter is exercised against a fixture response that mirrors
// the provider's documented response shape. This verifies the real parsing and
// normalization code (the same code that runs against live APIs) produces output
// conforming to the frontend Track contract.
//
// fetch is mocked at the global level; the adapter code under test is untouched.

import { test, describe, before } from 'node:test'
import assert from 'node:assert/strict'

// Configure provider credentials so adapters are "enabled" before import.
process.env.AUDIOUS_ENABLED = 'true'
process.env.JAMENDO_ENABLED = 'true'
process.env.JAMENDO_CLIENT_ID = 'test-client-id'
process.env.YOUTUBE_ENABLED = 'true'
process.env.YOUTUBE_API_KEY = 'test-key'
process.env.SPOTIFY_ENABLED = 'true'
process.env.SPOTIFY_CLIENT_ID = 'test-id'
process.env.SPOTIFY_CLIENT_SECRET = 'test-secret'

type FetchMock = (input: any, init?: any) => Promise<Response>

function jsonResponse(body: any, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

before(() => {
  // Install a fetch mock that routes by URL substring to the right fixture.
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input)

    // ---- Audius ----
    if (url.includes('api.audius.org') && url.includes('/tracks/search')) {
      return jsonResponse({
        tracks: [
          {
            id: 'a1',
            title: 'Midnight City Lights',
            duration: 218000, // ms
            downloadable: true,
            genre: 'Electronic',
            mood: 'Electronic',
            artwork: { url: 'https://img/audius-a1.jpg' },
            user: { id: 'u1', name: 'Astra Vale' },
            play_count: 1234,
          },
        ],
      })
    }
    if (url.includes('api.audius.org') && url.includes('/tracks/trending')) {
      return jsonResponse({
        tracks: [
          { id: 'a1', title: 'Midnight City Lights', duration: 218000, downloadable: true, artwork: { url: 'https://img/audius-a1.jpg' }, user: { id: 'u1', name: 'Astra Vale' } },
        ],
      })
    }

    // ---- Jamendo ----
    if (url.includes('api.jamendo.com') && url.includes('/tracks')) {
      return jsonResponse({
        tracks: [
          {
            id: '55',
            name: 'Velvet Skies',
            artist_name: 'Mira Sol',
            album_name: 'Soft Focus',
            image: 'https://img/jamendo-55.jpg',
            duration: 194,
            audio: 'https://audio.jamendo.com/track.mp3',
            audiodownload: '',
            license_cc: 'by-nc-sa',
          },
        ],
      })
    }

    // ---- YouTube ----
    if (url.includes('googleapis.com') && url.includes('/search')) {
      return jsonResponse({
        items: [
          {
            id: { kind: 'youtube#video', videoId: 'vid1' },
            snippet: {
              title: 'Neon Bloom',
              channelTitle: 'Sora',
              thumbnails: { high: { url: 'https://img/yt-vid1.jpg' } },
              description: 'a video',
            },
          },
        ],
      })
    }
    if (url.includes('googleapis.com') && url.includes('/videos')) {
      return jsonResponse({
        items: [{ id: 'vid1', contentDetails: { duration: 'PT3M38S' } }],
      })
    }

    // ---- Spotify: token ----
    if (url.includes('accounts.spotify.com') && url.includes('/api/token')) {
      return jsonResponse({ access_token: 'fake-token', expires_in: 3600 })
    }
    // ---- Spotify: search ----
    if (url.includes('api.spotify.com') && url.includes('/search')) {
      return jsonResponse({
        tracks: {
          items: [
            {
              id: 'sp1',
              name: 'The Quiet Between',
              duration_ms: 224000,
              artists: [{ name: 'Mira Sol', id: 'ar1' }],
              album: { name: 'Soft Focus', images: [{ url: 'https://img/sp-sp1.jpg' }] },
              external_urls: { spotify: 'https://open.spotify.com/track/sp1' },
              explicit: false,
            },
          ],
        },
      })
    }

    return jsonResponse({ error: 'not found' }, 404)
  }) as FetchMock
})

const { audiusAdapter } = await import('../providers/audius.ts')
const { jamendoAdapter } = await import('../providers/jamendo.ts')
const { youtubeAdapter } = await import('../providers/youtube.ts')
const { spotifyAdapter } = await import('../providers/spotify.ts')

// Shared contract checks against the frontend Track type.
function assertTrackContract(t: any, provider: string) {
  assert.equal(t.provider, provider)
  assert.equal(typeof t.id, 'string')
  assert.equal(typeof t.title, 'string')
  assert.equal(typeof t.artist, 'string')
  assert.equal(typeof t.artwork, 'string')
  assert.equal(typeof t.duration, 'number')
  assert.equal(typeof t.playable, 'boolean')
}

describe('Audius adapter', () => {
  test('search normalizes to Track contract with playable stream', async () => {
    const tracks = await audiusAdapter.search('lofi')
    assert.equal(tracks.length, 1)
    const t = tracks[0]
    assertTrackContract(t, 'Audius')
    assert.equal(t.title, 'Midnight City Lights')
    assert.equal(t.artist, 'Astra Vale')
    assert.equal(t.duration, 218, 'duration converted from ms to seconds')
    assert.equal(t.playable, true)
    assert.ok(t.streamUrl, 'downloadable track gets an authorized stream URL')
  })

  test('check() reports reachability', async () => {
    const r = await audiusAdapter.check()
    assert.equal(r.ok, true)
  })
})

describe('Jamendo adapter', () => {
  test('search normalizes to Track contract with license + audio stream', async () => {
    const tracks = await jamendoAdapter.search('chill')
    assert.equal(tracks.length, 1)
    const t = tracks[0]
    assertTrackContract(t, 'Jamendo')
    assert.equal(t.title, 'Velvet Skies')
    assert.equal(t.artist, 'Mira Sol')
    assert.equal(t.duration, 194)
    assert.equal(t.playable, true)
    assert.equal(t.license, 'by-nc-sa', 'license surfaced for attribution')
    assert.ok(t.streamUrl)
    assert.ok(t.externalUrl.includes('jamendo.com/track/55'))
  })
})

describe('YouTube adapter', () => {
  test('search normalizes to metadata-only Track (no stream)', async () => {
    const tracks = await youtubeAdapter.search('neon')
    assert.equal(tracks.length, 1)
    const t = tracks[0]
    assertTrackContract(t, 'YouTube')
    assert.equal(t.title, 'Neon Bloom')
    assert.equal(t.artist, 'Sora')
    assert.equal(t.duration, 218, 'ISO8601 PT3M38S -> 218 seconds')
    assert.equal(t.playable, false, 'YouTube never exposes a stream')
    assert.equal(t.streamUrl, undefined)
    assert.ok(t.externalUrl.includes('youtube.com/watch?v=vid1'))
  })
})

describe('Spotify adapter', () => {
  test('search normalizes to metadata-only Track (no unrestricted playback)', async () => {
    const tracks = await spotifyAdapter.search('quiet')
    assert.equal(tracks.length, 1)
    const t = tracks[0]
    assertTrackContract(t, 'Spotify')
    assert.equal(t.title, 'The Quiet Between')
    assert.equal(t.artist, 'Mira Sol')
    assert.equal(t.duration, 224)
    assert.equal(t.playable, false, 'Spotify never implies unrestricted playback')
    assert.equal(t.streamUrl, undefined)
    assert.ok(t.externalUrl.includes('open.spotify.com/track/sp1'))
  })
})
