// LIVE provider integration test.
// Run this in an environment that CAN reach the provider APIs and has real
// credentials configured (the Arena sandbox cannot reach provider hosts).
//
//   node server/scripts/test-providers.ts
//
// It exercises each provider's real search + check() against live APIs and
// prints a pass/fail report. No audio is downloaded; only metadata searches.

import { config } from '../config.ts'
import { audiusAdapter } from '../providers/audius.ts'
import { jamendoAdapter } from '../providers/jamendo.ts'
import { youtubeAdapter } from '../providers/youtube.ts'
import { spotifyAdapter } from '../providers/spotify.ts'
import { providerList } from '../providers/registry.ts'

async function main() {
  console.log('SONORA live provider test')
  console.log(`Audius enabled=${config.audius.enabled} Jamendo=${config.jamendo.enabled} YouTube=${config.youtube.enabled} Spotify=${config.spotify.enabled}\n`)

  const results: { name: string; ok: boolean; detail: string }[] = []

  for (const p of providerList) {
    const query = 'lofi'
    try {
      // Live reachability probe.
      const check = await p.check()
      if (!check.ok) {
        results.push({ name: p.name, ok: false, detail: `check failed: ${check.message}` })
        console.log(`✗ ${p.name} — check failed: ${check.message}`)
        continue
      }

      // Live search + normalization.
      const tracks = await p.search(query)
      const sample = tracks[0]
      if (!sample) {
        results.push({ name: p.name, ok: false, detail: 'check ok but search returned 0 results' })
        console.log(`✗ ${p.name} — search returned 0 results`)
        continue
      }

      const detail = `check ok; search returned ${tracks.length} tracks; sample="${sample.title}" by ${sample.artist} (playable=${sample.playable}, ${sample.duration}s)`
      results.push({ name: p.name, ok: true, detail })
      console.log(`✓ ${p.name} — ${detail}`)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      results.push({ name: p.name, ok: false, detail: msg })
      console.log(`✗ ${p.name} — ${msg}`)
    }
  }

  const passed = results.filter((r) => r.ok).length
  console.log(`\n${passed}/${results.length} providers passed live test.`)
  process.exit(passed === results.length ? 0 : 1)
}

main().catch((e) => {
  console.error('test script crashed:', e)
  process.exit(1)
})
