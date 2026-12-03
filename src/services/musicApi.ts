import { demoHome, demoPlaylists, demoTracks } from '../data/demo'
import type { HomeResponse, Playlist, SearchType, Track } from '../types/music'

/**
 * Single base-URL helper for every backend fetch. Relative URLs resolve
 * against the document origin, which fails inside the Android WebView (no
 * same-origin backend there), so the base is centralized here and overridable
 * via VITE_API_BASE_URL. Every request carries credentials and is wrapped in
 * try/catch so a failed call never throws out of the API layer.
 */
export const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '')

async function request<T>(path: string): Promise<T> {
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      headers: { Accept: 'application/json' },
      credentials: 'include',
    })
    if (!response.ok) throw new Error(`API request failed (${response.status})`)
    return (await response.json()) as T
  } catch (err) {
    throw err instanceof Error ? err : new Error('API request failed')
  }
}

export const musicApi = {
  async home(): Promise<HomeResponse> {
    try {
      return await request<HomeResponse>('/home')
    } catch {
      return demoHome
    }
  },
  async search(query: string, type: SearchType = 'all'): Promise<Track[]> {
    if (!query.trim()) return []
    try {
      const data = await request<{ tracks: Track[] }>(`/search?q=${encodeURIComponent(query)}&type=${type}`)
      return data.tracks || []
    } catch {
      const q = query.toLowerCase()
      return demoTracks.filter((t) => `${t.title} ${t.artist} ${t.album || ''} ${t.mood || ''}`.toLowerCase().includes(q))
    }
  },
  async playlists(): Promise<Playlist[]> {
    try {
      return await request<Playlist[]>('/playlists')
    } catch {
      return demoPlaylists
    }
  },
  async favorite(trackId: string, active: boolean): Promise<void> {
    try {
      await fetch(`${API_BASE}/me/favorites/${encodeURIComponent(trackId)}`, {
        method: active ? 'POST' : 'DELETE',
        credentials: 'include',
      })
    } catch {
      /* Local UI state remains available in demo mode. */
    }
  },
}
