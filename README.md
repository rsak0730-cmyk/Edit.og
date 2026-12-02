# SONORA — Independent Music App

A React + TypeScript music discovery and listening application with a real
WebGL2 optical-glass rendering engine, plus a Node.js backend integrating
Audius, Jamendo, YouTube Data API and Spotify Web API.

## What's included

- **Optical Glass Engine** — real-time WebGL2/GLSL optical rendering: screen-space
  refraction, chromatic dispersion, Fresnel reflections, GPU frosted glass,
  liquid distortion, and 6 reusable glass materials. No CSS `backdrop-filter`.
- Responsive dark Liquid Glass UI with violet/cyan ambient lighting.
- Home, Search, Explore, Favorites and Library views.
- Floating glass navigation dock and persistent mini-player.
- Full-screen player, queue drawer and search filters.
- Provider labels for Audius, Jamendo, YouTube and Spotify.
- Node.js backend with provider adapters, SQLite storage, auth and OAuth.
- Local demo catalogue so the interface is usable before backend integration.
- No emoji icons. Interface icons use Lucide SVG components.

## Run locally

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` if needed.
4. Run `npm run dev` (frontend) and `npm run server` (backend, optional for demo).

## Build

`npm run build`

## Product rules

- Do not scrape, rip, proxy, download or extract audio from YouTube or Spotify.
- YouTube playback must use an approved embedded player and comply with YouTube policies.
- Spotify API metadata/account features must comply with current Spotify developer terms.
- Audius and Jamendo tracks may only be played/used according to the provider's
  current API terms and each track's licence.
- Never remove provider ads, bypass paywalls, or misrepresent third-party playback restrictions.
