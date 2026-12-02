// Audius provider adapter.
// Documented endpoints (api.audius.org / api.audius.co, /v1):
//   GET /tracks/search?q=&limit=&sort=popularity   -> track search
//   GET /tracks/trending?time=&genre=&limit=        -> trending
//   GET /tracks/{id}                                 -> single track
//   GET /tracks/{id}/stream                           -> authorized stream (redirect to MP3)
// Audius is an open API (no key required); app_name is encouraged. When an
// AUDIOUS_API_KEY / AUDIOUS_API_SECRET is configured it is sent as query
// params server-side only. Playback: Audius explicitly authorizes streaming
// via /tracks/{id}/stream for downloadable tracks.

import { config } from '../config.ts'
import { buildUrl, fetchJson } from '../fetch.ts'
import type { NormalizedTrack, ProviderAdapter } from './types.ts'

type AudiusArtwork = { url: string; '100x100'?: string } | null
type AudiusTrack = {
  id: string
  title: string
  duration: number // milliseconds
  downloadable: boolean
  genre?: string
  mood?: string
  tags?: string
  artwork: AudiusArtwork
  user?: { id: string; name: string }
  play_count?: number
  streamUrl?: string
}

function toNormalized(t: AudiusTrack): NormalizedTrack {
  const artwork = t.artwork?.url || ''
  return {
    id: `audius:${t.id}`,
    providerTrackId: t.id,
    title: t.title,
    artist: t.user?.name || 'Unknown artist',
    providerArtistId: t.user?.id,
    album: undefined,
    artwork,
    duration: Math.round((t.duration || 0) / 1000), // ms -> seconds
    provider: 'Audius',
    streamUrl: t.downloadable ? `${config.audius.baseUrl}/v1/tracks/${t.id}/stream` : undefined,
    externalUrl: undefined,
    playable: !!t.downloadable,
    mood: t.mood || t.genre || undefined,
  }
}

// Audius accepts api_key / api_secret as query params when you have an app key.
// Sent server-side only; never exposed to the browser.
function authParams(): Record<string, string> {
  const p: Record<string, string> = {}
  if (config.audius.apiKey) p.api_key = config.audius.apiKey
  if (config.audius.apiSecret) p.api_secret = config.audius.apiSecret
  return p
}

export const audiusAdapter: ProviderAdapter = {
  name: 'Audius',
  enabled: config.audius.enabled,
  capability: {
    search: true,
    stream: true,
    metadata: true,
    lyrics: false,
    externalPlayer: false,
    notes: 'Full-track authorized streaming via Audius /tracks/{id}/stream for downloadable tracks only.',
  },

  async check() {
    if (!config.audius.enabled) return { ok: false, message: 'Audius disabled by configuration' }
    try {
      const data = await fetchJson<{ tracks?: AudiusTrack[] }>(
        buildUrl(`${config.audius.baseUrl}/v1/tracks/trending`, { time: 'week', limit: 1, ...authParams() })
      )
      const ok = Array.isArray(data?.tracks)
      return { ok, message: ok ? 'Audius reachable' : 'Audius returned unexpected shape' }
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : 'Audius unreachable' }
    }
  },

  async search(query) {
    if (!config.audius.enabled) return []
    const data = await fetchJson<{ tracks?: AudiusTrack[] }>(
      buildUrl(`${config.audius.baseUrl}/v1/tracks/search`, {
        q: query,
        limit: 20,
        sort: 'popularity',
        ...authParams(),
      })
    )
    return (data?.tracks || []).map(toNormalized)
  },

  async resolve(trackId) {
    // trackId is the provider-native id ("audius:<id>" or "<id>")
    const native = trackId.replace(/^audius:/, '')
    const data = await fetchJson<AudiusTrack>(
      buildUrl(`${config.audius.baseUrl}/v1/tracks/${native}`, { ...authParams() })
    )
    return data ? toNormalized(data) : null
  },
}
