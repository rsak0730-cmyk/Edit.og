// Unified music engine. Aggregates providers with per-provider isolation so a
// single provider outage never breaks the app. Normalizes to the frontend
// contract, caches metadata in SQLite (no audio), and resolves playback.

import { getDb } from './db.ts'
import { config } from './config.ts'
import { enabledProviders } from './providers/registry.ts'
import type { NormalizedTrack, ProviderName } from './providers/types.ts'

// --- Caching (metadata only, never audio) -----------------------------

export function cacheTracks(tracks: NormalizedTrack[]): void {
  if (!tracks.length) return
  const d = getDb()
  const stmt = d.prepare(`
    INSERT INTO provider_tracks
      (provider, provider_id, title, artist, artist_id, album, artwork, duration,
       stream_url, external_url, playable, explicit, mood, license, normalized_id, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, datetime('now'))
    ON CONFLICT(provider, provider_id) DO UPDATE SET
      title=excluded.title, artist=excluded.artist, artist_id=excluded.artist_id,
      album=excluded.album, artwork=excluded.artwork, duration=excluded.duration,
      stream_url=excluded.stream_url, external_url=excluded.external_url,
      playable=excluded.playable, explicit=excluded.explicit, mood=excluded.mood,
      license=excluded.license, updated_at=datetime('now')
  `)
  for (const t of tracks) {
    stmt.run(
      t.provider, t.providerTrackId || t.id, t.title, t.artist, t.providerArtistId || null,
      t.album || null, t.artwork, t.duration, t.streamUrl || null, t.externalUrl || null,
      t.playable ? 1 : 0, t.explicit ? 1 : 0, t.mood || null, t.license || null, t.id
    )
  }
}

export function cachedTrack(normalizedId: string): NormalizedTrack | null {
  const d = getDb()
  const row = d.prepare('SELECT * FROM provider_tracks WHERE normalized_id = ?').get(normalizedId) as
    | Record<string, any>
    | undefined
  return row ? rowToTrack(row) : null
}

function rowToTrack(r: Record<string, any>): NormalizedTrack {
  return {
    id: r.normalized_id,
    providerTrackId: r.provider_id,
    title: r.title,
    artist: r.artist,
    providerArtistId: r.artist_id,
    album: r.album,
    artwork: r.artwork,
    duration: r.duration,
    provider: r.provider as ProviderName,
    streamUrl: r.stream_url || undefined,
    externalUrl: r.external_url || undefined,
    playable: !!r.playable,
    explicit: r.explicit ? true : undefined,
    mood: r.mood,
    license: r.license,
  }
}

// --- Search aggregation (isolated per provider) ------------------------

export async function aggregateSearch(query: string, type: 'all' | 'tracks' | 'artists' | 'albums' = 'all'): Promise<NormalizedTrack[]> {
  const providers = enabledProviders()
  const results = await Promise.allSettled(
    providers.map((p) => p.search(query, type).catch((e) => {
      console.warn(`[engine] ${p.name} search failed:`, e instanceof Error ? e.message : e)
      return [] as NormalizedTrack[]
    }))
  )

  const tracks: NormalizedTrack[] = []
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') tracks.push(...r.value)
  })

  // Dedupe by normalized id, keep first occurrence.
  const seen = new Set<string>()
  const deduped = tracks.filter((t) => {
    if (seen.has(t.id)) return false
    seen.add(t.id)
    return true
  })

  cacheTracks(deduped)
  return deduped
}

// --- Track resolution --------------------------------------------------

export async function resolveTrack(normalizedId: string): Promise<NormalizedTrack | null> {
  // 1. Try cache first.
  const cached = cachedTrack(normalizedId)
  if (cached) return cached

  // 2. Resolve live from the provider that owns the id.
  const providerName = normalizedId.split(':')[0] as ProviderName
  const adapter = (await import('./providers/registry.ts')).getProvider(providerName)
  if (!adapter) return null
  try {
    const track = await adapter.resolve(normalizedId)
    if (track) cacheTracks([track])
    return track
  } catch (e) {
    console.warn(`[engine] resolve ${normalizedId} failed:`, e instanceof Error ? e.message : e)
    return null
  }
}

// --- Playback (authorized redirect only) ------------------------------
// Returns a 302 location only for providers that explicitly permit a direct
// playable URL. YouTube/Spotify never get a stream here.

export function resolveStreamUrl(track: NormalizedTrack): string | null {
  if (!track.playable || !track.streamUrl) return null
  if (track.provider !== 'Audius' && track.provider !== 'Jamendo') return null
  return track.streamUrl
}

// --- Home assembly ----------------------------------------------------

export async function buildHome(userId: string | null): Promise<{
  featured: NormalizedTrack[]
  recentlyPlayed: NormalizedTrack[]
  madeForYou: { id: string; name: string; description?: string; artwork: string; trackCount: number; tracks?: NormalizedTrack[] }[]
  trending: NormalizedTrack[]
}> {
  const providers = enabledProviders()

  // Trending: pull from providers that expose trending (Audius), else cached.
  let trending: NormalizedTrack[] = []
  const trendingResults = await Promise.allSettled(
    providers.map(async (p) => {
      // Adapters expose trending via search of a genre-free query is not ideal;
      // Audius supports /tracks/trending directly. We approximate via a
      // popularity search so all providers contribute consistently.
      return p.search('chill', 'tracks')
    })
  )
  trendingResults.forEach((r) => {
    if (r.status === 'fulfilled') trending.push(...r.value)
  })
  trending = dedupeTracks(trending).slice(0, 12)
  cacheTracks(trending)

  // Featured = top trending picks.
  const featured = trending.slice(0, 3)

  // Recently played: from DB, mapped back to cached tracks.
  const recentlyPlayed = userId
    ? recentPlaysFor(userId).map((t) => t).slice(0, 6)
    : []

  // Made for you: curated system playlists built from cached tracks.
  const madeForYou = buildCuratedPlaylists(trending)

  return { featured, recentlyPlayed, madeForYou, trending }
}

function dedupeTracks(tracks: NormalizedTrack[]): NormalizedTrack[] {
  const seen = new Set<string>()
  return tracks.filter((t) => {
    if (seen.has(t.id)) return false
    seen.add(t.id)
    return true
  })
}

export function recentPlaysFor(userId: string): NormalizedTrack[] {
  const d = getDb()
  const rows = d.prepare(
    'SELECT track_id FROM recent_plays WHERE user_id = ? ORDER BY played_at DESC LIMIT 20'
  ).all(userId) as { track_id: string }[]
  const out: NormalizedTrack[] = []
  for (const r of rows) {
    const t = cachedTrack(r.track_id)
    if (t) out.push(t)
  }
  return out
}

function buildCuratedPlaylists(tracks: NormalizedTrack[]) {
  const byMood = new Map<string, NormalizedTrack[]>()
  for (const t of tracks) {
    const m = t.mood || 'Discovery'
    if (!byMood.has(m)) byMood.set(m, [])
    byMood.get(m)!.push(t)
  }
  return Array.from(byMood.entries()).slice(0, 4).map(([mood, ts], i) => ({
    id: `curated:${mood}`,
    name: `${mood} Sessions`,
    description: `A ${mood.toLowerCase()} collection, handpicked for SONORA.`,
    artwork: ts[0]?.artwork || '',
    trackCount: ts.length,
    tracks: ts,
  }))
}

// --- Lyrics -----------------------------------------------------------
// None of the integrated providers expose a lyrics endpoint we are permitted
// to use. Return a clear "not available" so the frontend degrades gracefully.

export function getLyrics(_trackId: string): { available: boolean; lyrics: string; source: string } {
  return { available: false, lyrics: '', source: 'none' }
}

export { config }
