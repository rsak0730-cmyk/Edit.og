# SONORA — Provider Capability Matrix

Exact capability and restriction per provider. This is the authoritative source
for what each integration supports. Also returned live by `GET /api/status`.

| Provider | Search | Stream (direct) | Metadata | Lyrics | External Player | Playable in-app | Notes / Restrictions |
|---|:--:|:--:|:--:|:--:|:--:|:--:|---|
| **Audius** | ✅ | ✅ | ✅ | ❌ | ❌ | ✅ (downloadable only) | Full-track authorized streaming via `/tracks/{id}/stream`, only for `downloadable` tracks. Open API. |
| **Jamendo** | ✅ | ✅ | ✅ | ❌ | ❌ | ✅ (license-permitting) | Streams via the per-track `audio` URL. Subject to each track's CC license; license surfaced for attribution. Requires `JAMENDO_CLIENT_ID`. |
| **YouTube** | ✅ | ❌ | ✅ | ❌ | ✅ (IFrame) | ❌ | **Metadata/discovery only.** Playback via the official IFrame Player API. No audio extraction, no proxying, no hidden/background playback; ads and controls respected. Requires `YOUTUBE_API_KEY`. |
| **Spotify** | ✅ | ❌ | ✅ | ❌ | ✅ (Web Player) | ❌ | **Catalogue metadata & optional account sync only.** Opens the official Spotify Web Player. Never implies unrestricted playback; never bypasses Premium. Requires `SPOTIFY_CLIENT_ID` + `SECRET`. |

## What this means for the UI

- **Playable tracks** (Audius/Jamendo) show `playable:true` with a `streamUrl`.
  The backend issues a `302` redirect to the provider's authorized stream —
  SONORA never proxies or stores the audio.
- **Non-playable tracks** (YouTube/Spotify) show `playable:false` with an
  `externalUrl`. Selecting them opens the provider's official player; the UI
  never implies in-app streaming for these.
- A provider outage is isolated: search/home continue from the remaining
  providers and cached metadata.

## Blocked / gated items

- **YouTube audio extraction / proxying** — prohibited by policy; not implemented.
- **Spotify in-app streaming** — not authorized by the Spotify Web API; not
  implemented. Spotify account sync requires OAuth PKCE + development-mode
  user allowlisting (only the registered dev accounts can authorize).
- **Lyrics** — none of the four integrated providers expose a lyrics endpoint
  SONORA is permitted to use; `/api/tracks/:id/lyrics` returns
  `{ available: false }` so the UI degrades gracefully.
- **Offline downloads** — not implemented; only permitted where explicit
  download rights exist (none currently integrated).
