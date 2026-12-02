// Provider registry — the single place that knows about every provider.
// The unified engine talks to adapters through this list.

import type { ProviderAdapter, ProviderName } from './types.ts'
import { audiusAdapter } from './audius.ts'
import { jamendoAdapter } from './jamendo.ts'
import { youtubeAdapter } from './youtube.ts'
import { spotifyAdapter } from './spotify.ts'

export const providers: Record<ProviderName, ProviderAdapter> = {
  Audius: audiusAdapter,
  Jamendo: jamendoAdapter,
  YouTube: youtubeAdapter,
  Spotify: spotifyAdapter,
}

export const providerList = Object.values(providers)

export function getProvider(name: string): ProviderAdapter | undefined {
  return (providers as Record<string, ProviderAdapter>)[name]
}

export function enabledProviders(): ProviderAdapter[] {
  return providerList.filter((p) => p.enabled)
}

// The capability matrix surfaced to the frontend (settings/diagnostics).
export function capabilityMatrix() {
  return providerList.map((p) => ({
    provider: p.name,
    enabled: p.enabled,
    ...p.capability,
  }))
}
