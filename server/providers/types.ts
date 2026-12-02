// Normalized provider contract. These shapes mirror the frontend's
// src/types/music.ts exactly so the API adapter needs no mapping changes.

export type ProviderName = 'Audius' | 'Jamendo' | 'YouTube' | 'Spotify'

export type NormalizedTrack = {
  id: string
  title: string
  artist: string
  album?: string
  artwork: string
  duration: number
  provider: ProviderName
  streamUrl?: string
  externalUrl?: string
  playable: boolean
  explicit?: boolean
  mood?: string
  // internal-only fields (not exposed as the core contract, but useful for the engine)
  providerTrackId?: string
  providerArtistId?: string
  license?: string
}

export type NormalizedPlaylist = {
  id: string
  name: string
  description?: string
  artwork: string
  trackCount: number
  tracks?: NormalizedTrack[]
}

export type ProviderCapability = {
  search: boolean
  stream: boolean          // direct authorized playback URL
  metadata: boolean
  lyrics: boolean
  externalPlayer: boolean  // opens official provider player
  notes: string
}

export type ProviderAdapter = {
  name: ProviderName
  enabled: boolean
  capability: ProviderCapability
  /** Lightweight liveness probe used by /api/health and /api/status. */
  check(): Promise<{ ok: boolean; message: string }>
  search(query: string, type: 'all' | 'tracks' | 'artists' | 'albums'): Promise<NormalizedTrack[]>
  resolve(trackId: string): Promise<NormalizedTrack | null>
  lyrics?(trackId: string): Promise<string | null>
}
