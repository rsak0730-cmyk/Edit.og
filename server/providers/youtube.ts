// YouTube provider adapter — OFFICIAL YouTube Data API v3 for discovery ONLY.
// Playback is via the official IFrame Player API on the frontend; this backend
// never extracts, proxies or downloads audio. YouTube results are metadata-only
// (playable:false) with an externalUrl that opens the official watch/embed page.
//
// Documented endpoints (www.googleapis.com/youtube/v3):
//   GET /search?part=snippet&q=&type=video&maxResults=&key=
//   GET /videos?part=contentDetails&id=&key=     (to resolve duration)
// search.list (snippet) does NOT return duration, so we batch a videos.list call.

import { config } from '../config.ts'
import { buildUrl, fetchJson } from '../fetch.ts'
import type { NormalizedTrack, ProviderAdapter } from './types.ts'

const API_BASE = 'https://www.googleapis.com/youtube/v3'

type YtSearchItem = {
  id?: { kind?: string; videoId?: string }
  snippet?: {
    title?: string
    channelTitle?: string
    description?: string
    thumbnails?: { medium?: { url?: string }; high?: { url?: string } }
    publishedAt?: string
  }
}

type YtVideoItem = {
  id?: string
  contentDetails?: { duration?: string } // ISO 8601, e.g. PT3M45S
}

// Parse an ISO 8601 duration (PT#H#M#S) into seconds.
function parseIsoDuration(iso: string | undefined): number {
  if (!iso) return 0
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso)
  if (!m) return 0
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0)
}

function toNormalized(videoId: string, item: YtSearchItem, duration: number): NormalizedTrack {
  const s = item.snippet || {}
  return {
    id: `youtube:${videoId}`,
    providerTrackId: videoId,
    title: s.title || 'Untitled video',
    artist: s.channelTitle || 'Unknown channel',
    album: undefined,
    artwork: s.thumbnails?.high?.url || s.thumbnails?.medium?.url || '',
    duration,
    provider: 'YouTube',
    // NO streamUrl — YouTube audio must not be extracted or proxied.
    externalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    playable: false,
    mood: undefined,
  }
}

export const youtubeAdapter: ProviderAdapter = {
  name: 'YouTube',
  enabled: config.youtube.enabled,
  capability: {
    search: true,
    stream: false, // never extract/proxy audio
    metadata: true,
    lyrics: false,
    externalPlayer: true, // official IFrame Player API
    notes: 'Metadata + discovery only (API key). Optional Google OAuth enables user-authorized features. Playback uses the official YouTube IFrame Player; no audio extraction.',
  },

  async check() {
    if (!config.youtube.enabled) return { ok: false, message: 'YouTube disabled by configuration' }
    if (!config.youtube.apiKey) return { ok: false, message: 'YouTube API key not configured' }
    const oauth = config.youtube.googleClientId && config.youtube.googleClientSecret
      ? ' (Google OAuth configured)'
      : ' (Google OAuth not configured — anonymous discovery only)'
    try {
      const data = await fetchJson<{ items?: YtSearchItem[] }>(
        buildUrl(`${API_BASE}/search`, {
          part: 'snippet',
          q: 'music',
          type: 'video',
          maxResults: 1,
          key: config.youtube.apiKey,
        })
      )
      const ok = Array.isArray(data?.items)
      return { ok, message: (ok ? 'YouTube Data API reachable' : 'YouTube returned unexpected shape') + oauth }
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : 'YouTube unreachable' }
    }
  },

  async search(query) {
    if (!config.youtube.enabled || !config.youtube.apiKey) return []
    const data = await fetchJson<{ items?: YtSearchItem[] }>(
      buildUrl(`${API_BASE}/search`, {
        part: 'snippet',
        q: query,
        type: 'video',
        maxResults: 15,
        key: config.youtube.apiKey,
        videoEmbeddable: 'true', // only embeddable videos
      })
    )

    const items = (data?.items || []).filter(
      (it) => it.id?.kind === 'youtube#video' && it.id.videoId
    )
    if (!items.length) return []

    const videoIds = items.map((it) => it.id!.videoId!).join(',')
    // Resolve durations in one batched call (1 quota unit, cheap).
    let durations: Record<string, number> = {}
    try {
      const v = await fetchJson<{ items?: YtVideoItem[] }>(
        buildUrl(`${API_BASE}/videos`, { part: 'contentDetails', id: videoIds, key: config.youtube.apiKey })
      )
      for (const vid of v?.items || []) {
        if (vid.id) durations[vid.id] = parseIsoDuration(vid.contentDetails?.duration)
      }
    } catch {
      // duration is a nice-to-have; search still returns results without it.
    }

    return items.map((it) => toNormalized(it.id!.videoId!, it, durations[it.id!.videoId!] || 0))
  },

  async resolve(trackId) {
    if (!config.youtube.apiKey) return null
    const videoId = trackId.replace(/^youtube:/, '')
    const data = await fetchJson<{ items?: YtVideoItem[] }>(
      buildUrl(`${API_BASE}/videos`, { part: 'snippet,contentDetails', id: videoId, key: config.youtube.apiKey })
    )
    const item = data?.items?.[0]
    if (!item) return null
    // We need snippet too, so re-fetch lightly via search-by-id is overkill;
    // build a minimal normalized track from videos.list contentDetails.
    return {
      id: `youtube:${videoId}`,
      providerTrackId: videoId,
      title: 'YouTube video',
      artist: 'YouTube',
      artwork: '',
      duration: parseIsoDuration(item.contentDetails?.duration),
      provider: 'YouTube',
      externalUrl: `https://www.youtube.com/watch?v=${videoId}`,
      playable: false,
    }
  },
}
