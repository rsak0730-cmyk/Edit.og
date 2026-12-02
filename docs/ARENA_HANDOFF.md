# Arena.ai implementation handoff — follow exactly

## Role split
You are responsible for backend, API/provider integrations, database, authentication, deployment and wiring this existing frontend to those services.

**You are NOT responsible for designing, redesigning, restyling, replacing, or regenerating the frontend.** The supplied React interface is the approved design. Preserve its layout, spacing, typography, colours, CSS effects, responsive behaviour, component hierarchy and interactions. Do not replace it with a generic dashboard or template. Do not change the design system unless the user explicitly asks.

Do not rebuild the frontend from screenshots. Work inside the existing project and connect its current API adapter.

## Product
SONORA is an independent music discovery/listening app with one unified interface and multiple legitimate providers:
- Audius: catalogue discovery and playback only where current Audius API terms permit.
- Jamendo: independent music and track playback subject to each track's licence and Jamendo terms.
- YouTube: search/discovery metadata and official embedded player only. Do not extract audio, hide ads, or enable prohibited background/offline playback.
- Spotify: metadata and optional account integration only as currently permitted. Do not assume Spotify API provides unrestricted playback. Do not bypass Premium or Spotify restrictions.

The user does not have their own audio storage. Do not introduce a self-hosted audio library or require the user to upload/store music. Store only permitted metadata, user preferences, playlists and provider identifiers.

## Required backend work
1. Inspect the existing frontend and `src/services/musicApi.ts`.
2. Implement secure backend routes matching `src/types/music.ts` and the API adapter:
   - `GET /api/health`
   - `GET /api/home`
   - `GET /api/search?q=&type=all`
   - `GET /api/tracks/:id`
   - `GET /api/tracks/:id/stream` only when a provider explicitly permits a direct playable URL. Never proxy restricted YouTube/Spotify audio.
   - `GET /api/tracks/:id/lyrics`
   - `GET /api/playlists`
   - `POST /api/playlists`
   - `POST /api/playlists/:id/tracks`
   - `DELETE /api/playlists/:id/tracks/:trackId`
   - `GET /api/me/library`
   - `POST /api/me/favorites/:trackId`
   - `DELETE /api/me/favorites/:trackId`
3. Implement provider adapters as separate modules. Normalize results to the `Track`, `Artist`, `Album` and `Playlist` types in `src/types/music.ts`.
4. Add provider attribution and required outbound links/branding. Keep provider identity visible on results and player.
5. Add robust timeouts, retries with backoff for transient failures, rate-limit handling, input validation, caching only where terms allow, and graceful per-provider failure. One provider outage must not break the app.
6. Do not expose API keys, client secrets, database credentials or signing secrets to the browser. Use server-side environment variables.
7. For Spotify OAuth, use the currently supported authorization flow and verify current development-mode eligibility and playback restrictions before implementing. Do not promise playback unless it is actually supported.
8. For YouTube, use the official YouTube Data API for discovery and the official IFrame Player API for playback. Respect branding, ads, player controls, attribution, and all developer policies. No audio extraction or hidden playback.
9. For Audius and Jamendo, check current API documentation, terms, quotas and per-track licence. A track is playable only if the provider supplies an authorized playback method.
10. Add a database migration/schema for users (if auth is implemented), playlists, playlist tracks, favorites, recent plays and provider metadata. Avoid storing third-party audio files.
11. Add authentication only if needed for sync. Provide guest/local use if practical. Do not add a fake login screen.
12. Implement a provider status/diagnostics route for the frontend settings area if useful.

## Frontend connection rules
- Keep the existing components and styles intact.
- Set `VITE_API_BASE_URL` to the deployed backend base URL.
- Replace demo fallback with live results when API succeeds; retain demo fallback only for local development or graceful empty/error states.
- Map backend response fields to the existing TypeScript interfaces. Do not change interface design to accommodate backend output.
- Preserve keyboard accessibility, reduced-motion support, mobile safe areas and responsive layout.
- Ensure player controls only appear enabled when the selected provider supports the action. Show clear provider-specific limitations.

## Acceptance criteria
- `npm install` and `npm run build` pass.
- Home/search/explore/library/favorites all load without console errors.
- Search returns normalized provider results and shows source attribution.
- Selecting a playable track starts the authorized player.
- Selecting a YouTube item opens/uses the official embedded player, not an extracted audio stream.
- Spotify results never falsely imply unrestricted playback.
- Favorites and playlists persist for signed-in users (or locally for guests if auth is deferred).
- Mini-player, full player, queue, seek and background playback are enabled only where the source/provider allows them.
- Provider failure is isolated and communicated without crashing the app.
- No secret appears in frontend bundle, browser storage or source control.

## Final deliverables
Return:
1. Implemented backend and database changes.
2. `.env.example` listing server-only variables (no real secrets).
3. Setup/deployment instructions.
4. A provider capability matrix showing exactly what is supported and restricted.
5. Evidence that build and integration tests pass.
6. A list of anything blocked by provider approval, account eligibility, quota or licensing.

Do not redesign the frontend.

## Frontend visual-engine update (December 2026)
The SONORA frontend now uses an original GPU optical-light engine (`src/components/GlassEngine.tsx`) and layered specular surface styling. Do not replace it with generic CSS glassmorphism and do not add `backdrop-filter: blur()` or `filter: blur()` to UI surfaces.

- WebGL2 fragment shader renders animated violet/cyan light fields and caustic-like highlights.
- Optical surfaces use layered gradients, edge highlights, Fresnel-inspired rim lighting, and specular reflections rather than CSS backdrop blur.
- Mobile rendering is capped at device-pixel-ratio 1 and a lower frame cadence; desktop is capped at 1.35 DPR.
- Rendering pauses when the tab is hidden and respects reduced-motion preferences.
- If WebGL2 is unavailable, the UI uses a static layered optical-surface fallback.
- Preserve the existing React app, provider adapters, route/API contracts, and all playback restrictions. Arena should focus on backend/API work and must not redesign or replace the frontend visual engine.

This is an original implementation inspired by publicly demonstrated optical-glass techniques; do not copy proprietary Vision Pictures assets, code, or exact compositions.