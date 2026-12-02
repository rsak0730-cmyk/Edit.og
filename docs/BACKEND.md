# SONORA — Backend Architecture & Deployment

This document describes the SONORA backend, database schema, API integrations,
environment variables and deployment. The frontend is unchanged (see
`docs/ARENA_HANDOFF.md` for the design boundary).

## 1. Architecture

The backend is a **zero-native-dependency** Node 22 service written in native
TypeScript (run with `node`, no compile step). It uses only Node built-ins:

- `node:http` — HTTP server + router
- `node:sqlite` — embedded SQLite database (no external DB server)
- `node:crypto` — session signing, PKCE
- Global `fetch` — provider calls

```
src/ (frontend, unchanged)
  └─ services/musicApi.ts ── /api ──┐
                                    │  (Vite dev proxy in dev / reverse proxy in prod)
server/ (backend)                   ▼
  config.ts        env + validation (server-only secrets)
  db.ts            SQLite schema + migrations
  http.ts          router, JSON/redirect helpers, timeouts, CORS
  fetch.ts         outbound fetch with retries + backoff
  auth.ts          guest/session tokens, PKCE helpers
  engine.ts        unified music engine (aggregation, cache, resolution)
  routes.ts        all /api endpoints
  providers/
    types.ts       normalized contract (mirrors src/types/music.ts)
    audius.ts      Audius adapter
    jamendo.ts     Jamendo adapter
    youtube.ts     YouTube Data API v3 adapter (metadata only)
    spotify.ts     Spotify Web API adapter (metadata + optional PKCE)
    registry.ts    provider list + capability matrix
  index.ts         entry point
```

### Design principles

- **Provider isolation.** Every provider is called through `Promise.allSettled`.
  One provider outage or timeout never breaks search/home — failed providers
  are logged and skipped, the rest still return.
- **Capability-aware playback.** Each adapter declares a `capability` block.
  The engine only issues a stream URL for providers that explicitly permit a
  direct playable URL (Audius, Jamendo). YouTube and Spotify are always
  `playable:false` with an `externalUrl` to their official player.
- **No audio is stored or proxied.** Metadata is cached; playback for
  Audius/Jamendo is a `302` redirect to the provider's authorized stream URL.
  YouTube audio is never extracted.
- **Secrets stay server-side.** No provider key, DB path or signing secret is
  ever sent to the browser.

## 2. Database Schema (SQLite)

See `server/db.ts` for the migration. Tables:

| Table | Purpose |
|---|---|
| `users` | Accounts. Guests are real rows with `is_guest=1`. |
| `sessions` | Server-signed session tokens (for Spotify account sync). |
| `playlists` | User playlists (`is_system=0` are user-created). |
| `playlist_tracks` | Playlist membership (track id + position). |
| `favorites` | Per-user favorited track ids. |
| `recent_plays` | Per-user recently played track ids (drives Home). |
| `provider_tracks` | Normalized provider metadata cache (no audio). |
| `provider_status` | Latest provider diagnostics snapshot. |

Only **metadata, identifiers and user preferences** are stored. No third-party
audio files are stored.

## 3. API Integrations

All four providers are normalized to the frontend `Track` contract. Search
aggregates across all enabled providers with deduplication by normalized id.

### Audius (`server/providers/audius.ts`)
- Endpoints: `GET /v1/tracks/search`, `/v1/tracks/{id}`, `/v1/tracks/{id}/stream`.
- Open API (no key required); `AUDIOUS_API_KEY` optional.
- Playback: authorized full-track stream for `downloadable` tracks.

### Jamendo (`server/providers/jamendo.ts`)
- Endpoints: `GET /v3.0/tracks/?client_id=&search=&format=json&audioformat=mp32`.
- Requires free `JAMENDO_CLIENT_ID`.
- Playback: streams via the per-track `audio` URL; surfaces the CC `license_cc`
  for attribution. Playable per each track's license.

### YouTube (`server/providers/youtube.ts`)
- Endpoints: `GET /youtube/v3/search` (discovery) + `videos.list` (duration).
- Requires `YOUTUBE_API_KEY`.
- **Metadata only.** `playable:false`, `externalUrl` → official watch page.
  Playback uses the official IFrame Player API on the frontend. No audio
  extraction, no proxying, ads/controls respected.

### Spotify (`server/providers/spotify.ts`)
- Client Credentials flow for catalogue search/metadata.
- Authorization Code + **PKCE** for optional account sync (top tracks).
- **Metadata only.** `playable:false`, `externalUrl` → official Web Player.
  Never implies unrestricted playback; never bypasses Premium.

## 4. Environment Variables & Credential Management

See **`docs/CREDENTIALS.md`** for the full credential inventory, required vs.
optional breakdown, and the security guarantees. All provider secrets are
server-side only — never in the frontend bundle, browser storage, or API
responses.

| Variable | Required | Purpose |
|---|---|---|
| `PORT` / `HOST` / `NODE_ENV` | no | Backend bind + environment. |
| `PUBLIC_BASE_URL` | for OAuth | Public base, builds OAuth redirect targets. |
| `SESSION_SECRET` | **yes** in prod | Signs session/PKCE tokens (HMAC). |
| `TOKEN_ENCRYPTION_KEY` | **yes** in prod | Encrypts OAuth tokens at rest (AES-256-GCM, base64 32-byte). |
| `TOKEN_ENCRYPTION_KEY_PREVIOUS` | no | Previous encryption key (rotation only). |
| `STRICT_CREDENTIALS` | no | Fail fast at startup if a required credential is missing. |
| `RATE_LIMIT_PER_MINUTE` | no | Per-IP request rate limit (default 180). |
| `FORCE_HTTPS` / `TRUST_PROXY` | prod | HTTPS redirect + proxy header trust. |
| `DATABASE_URL` | recommended | SQLite path (`sqlite:...`, a path, or `:memory:`). |
| `AUDIOUS_ENABLED` / `AUDIOUS_API_KEY` / `AUDIOUS_API_SECRET` | optional | Audius toggle + optional key/secret. |
| `JAMENDO_ENABLED` / `JAMENDO_CLIENT_ID` | for Jamendo | Jamendo toggle + client id (required). |
| `YOUTUBE_ENABLED` / `YOUTUBE_API_KEY` | for YouTube | YouTube toggle + API key (required). |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | optional | YouTube OAuth (user-authorized features). |
| `SPOTIFY_ENABLED` / `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` | for Spotify | Spotify toggle + credentials (required). |
| `SPOTIFY_REDIRECT_URI` / `SPOTIFY_OAUTH_ENABLED` / `SPOTIFY_SCOPE` | optional | Spotify account sync (PKCE). |

**Disconnect & rotation** — `DELETE /api/me/spotify` revokes tokens at Spotify,
deletes encrypted tokens and clears the OAuth session-binding cookie (scoped to
the current user). Encryption keys are independent of `SESSION_SECRET` and
rotation is fingerprint-tagged (see `docs/CREDENTIALS.md` §6 and
`server/scripts/rotate-tokens.mjs`).
**Startup validation:** the backend logs a clear, redacted credential diagnostic
at boot (presence only — never values). With `STRICT_CREDENTIALS=true` it exits
if a required credential is missing. `GET /api/credentials` exposes the same
redacted report; `GET /api/health` reports per-provider reachability.

Frontend (`.env` / `vite`): `VITE_API_BASE_URL` (default `/api`). In dev the
Vite proxy forwards `/api` to the backend, so no absolute URL is needed.

## 5. Deployment

### Local development
```bash
# 1. Backend
cp .env.example .env            # fill provider credentials
npm run server                  # http://localhost:3000/api

# 2. Frontend (in a second terminal)
npm install
npm run dev                     # http://localhost:5173  (proxies /api -> :3000)
```

### Production
1. Build the frontend: `npm run build` → `dist/`.
2. Serve `dist/` with any static host (Vercel/Netlify/nginx).
3. Run the backend (`node server/index.ts`) behind the same origin or a
   reverse proxy. Point the reverse proxy at `/api/*`.
4. Set `VITE_API_BASE_URL` at **build time** to the deployed backend base
   (e.g. `https://api.sonora.example/api`).
5. Set all server-only env vars in the backend process environment.

The backend is a single long-running Node process; run it with a process
manager (systemd, `pm2`, etc.). SQLite is embedded, so no external database is
required; mount `server/data/` for persistence.

## 6. Testing

```bash
npm test                        # 15 tests: 5 provider normalization + 10 HTTP/engine
npm run test:providers          # LIVE provider test (run where provider APIs are reachable)
```

The `test:providers` script hits the real provider APIs. It must be run in an
environment that can reach the provider hosts and has credentials configured —
the Arena sandbox cannot reach provider hosts (outbound is restricted to
GitHub/npm/PyPI), so live provider responses must be verified by the operator
using this script.
