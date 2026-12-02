export type Provider = 'Audius' | 'Jamendo' | 'YouTube' | 'Spotify' | 'Local'
export type Track = {
  id: string
  title: string
  artist: string
  album?: string
  artwork: string
  duration: number
  provider: Provider
  streamUrl?: string
  externalUrl?: string
  playable: boolean
  explicit?: boolean
  mood?: string
}
export type Playlist = {
  id: string
  name: string
  description?: string
  artwork: string
  trackCount: number
  tracks?: Track[]
}
export type SearchType = 'all' | 'tracks' | 'artists' | 'albums' | 'playlists'
export type HomeResponse = {
  featured: Track[]
  recentlyPlayed: Track[]
  madeForYou: Playlist[]
  trending: Track[]
}