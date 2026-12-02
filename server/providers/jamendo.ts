// Jamendo provider adapter.
// Documented endpoints (api.jamendo.com/v3.0):
//   GET /tracks/?client_id=&format=json&search=&limit=&audioformat=mp32
//   GET /tracks/?client_id=&format=json&id=<trackId>
// Requires a free client_id from devportal.jamendo.com.
// Playback: Jamendo authorizes streaming via the per-track `audio` URL, subject
// to each track's license (CC BY / CC BY-NC etc.). We surface the license and
// require attribution where applicable.

import { config } from '../config.ts'
import { buildUrl, fetchJson } from '../fetch.ts'
import type { NormalizedTrack, ProviderAdapter } from './types.ts'

type JamendoTrack = {
  id: string
  name: string
  artist_name?: string
  artist_id?: string
  album_name?: string
  album_id?: string
  image?: string
  duration?: number // seconds
  audio?: string
  audiodownload?: string
  license_cc?: string
  lyrics?: string
}

function toNormalized(t: JamendoTrack): NormalizedTrack {
  const hasAudio = !!t.audio
  // Jamendo tracks with a license that permits the use may be played via audio URL.
  const playable = hasAudio
  return {
    id: `jamendo:${t.id}`,
    providerTrackId: t.id,
    title: t.name,
    artist: t.artist_name || 'Unknown artist',
    providerArtistId: t.artist_id,
    album: t.album_name || undefined,
    artwork: t.image || '',
    duration: t.duration || 0,
    provider: 'Jamendo',
    streamUrl: playable ? t.audio : undefined,
    externalUrl: `https://www.jamendo.com/track/${t.id}`,
    playable,
    mood: undefined,
    license: t.license_cc || undefined,
  }
}

export const jamendoAdapter: ProviderAdapter = {
  name: 'Jamendo',
  enabled: config.jamendo.enabled,
  capability: {
    search: true,
    stream: true,
    metadata: true,
    lyrics: false,
    externalPlayer: false,
    notes: 'Independent music streamed via Jamendo audio URLs; respects per-track CC licenses and attribution.',
  },

  async check() {
    if (!config.jamendo.enabled) return { ok: false, message: 'Jamendo disabled by configuration' }
    if (!config.jamendo.clientId) return { ok: false, message: 'Jamendo client_id not configured' }
    try {
      const data = await fetchJson<{ tracks?: JamendoTrack[] }>(
        buildUrl(`${config.jamendo.baseUrl}/tracks/`, {
          client_id: config.jamendo.clientId,
          format: 'json',
          limit: 1,
        })
      )
      const ok = Array.isArray(data?.tracks)
      return { ok, message: ok ? 'Jamendo reachable' : 'Jamendo returned unexpected shape' }
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : 'Jamendo unreachable' }
    }
  },

  async search(query) {
    if (!config.jamendo.enabled || !config.jamendo.clientId) return []
    const data = await fetchJson<{ tracks?: JamendoTrack[] }>(
      buildUrl(`${config.jamendo.baseUrl}/tracks/`, {
        client_id: config.jamendo.clientId,
        format: 'json',
        search: query,
        limit: 20,
        audioformat: 'mp32',
      })
    )
    return (data?.tracks || []).map(toNormalized)
  },

  async resolve(trackId) {
    if (!config.jamendo.clientId) return null
    const native = trackId.replace(/^jamendo:/, '')
    const data = await fetchJson<{ tracks?: JamendoTrack[] }>(
      buildUrl(`${config.jamendo.baseUrl}/tracks/`, {
        client_id: config.jamendo.clientId,
        format: 'json',
        id: native,
      })
    )
    const track = data?.tracks?.[0]
    return track ? toNormalized(track) : null
  },
}
