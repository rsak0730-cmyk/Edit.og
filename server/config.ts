// Server-only configuration. NONE of these values are ever sent to the browser.
// All provider secrets, DB credentials and signing keys live here on the server.

function bool(v: string | undefined, fallback = false): boolean {
  if (v === undefined || v === '') return fallback
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())
}

const audiusBase = (process.env.AUDIOUS_BASE_URL || 'https://api.audius.org').replace(/\/$/, '')
const jamendoBase = (process.env.JAMENDO_BASE_URL || 'https://api.jamendo.com/v3.0').replace(/\/$/, '')

export const config = {
  // --- Runtime / environment -------------------------------------------
  // Use nullish coalescing so PORT=0 (ephemeral) is honored, unlike `|| 3000`.
  port: process.env.PORT === undefined ? 3000 : Number(process.env.PORT),
  host: process.env.HOST || '0.0.0.0',
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: (process.env.NODE_ENV || 'development') === 'production',

  // Public base used to build outbound "open in provider" links. Server-derived
  // so the browser never needs to know provider internals.
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, ''),

  // HTTPS: redirect plain HTTP -> HTTPS when FORCE_HTTPS is set (production).
  forceHttps: bool(process.env.FORCE_HTTPS, false),
  // Trust X-Forwarded-* headers (set when behind a TLS-terminating reverse proxy).
  trustProxy: bool(process.env.TRUST_PROXY, false),

  // --- Security --------------------------------------------------------
  // Signs guest/session tokens. MUST be a long random secret in production.
  // A built-in dev default is used only when NODE_ENV != production.
  sessionSecret:
    process.env.SESSION_SECRET ||
    (process.env.NODE_ENV === 'production' ? '' : 'dev-only-insecure-session-secret'),

  // Independent key for encrypting OAuth tokens at rest (AES-256-GCM).
  // MUST be a base64-encoded 32-byte raw key. Independent from SESSION_SECRET
  // so rotating session signing does not invalidate encrypted tokens (and vice
  // versa). TOKEN_ENCRYPTION_KEY_PREVIOUS is the prior key, kept only to
  // decrypt tokens written before a rotation.
  tokenEncryptionKey: process.env.TOKEN_ENCRYPTION_KEY || '',
  tokenEncryptionKeyPrevious: process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS || '',

  // When true, startup fails fast if a required provider credential is missing.
  strictCredentials: bool(process.env.STRICT_CREDENTIALS, false),

  // Per-IP request rate limiting (requests per minute). 0 disables.
  rateLimitPerMinute: Number(process.env.RATE_LIMIT_PER_MINUTE ?? 180),

  // --- Database --------------------------------------------------------
  // DATABASE_URL is the canonical source. For SQLite it may be a path, a
  // `sqlite:` URL, or `:memory:`. DATABASE_FILE is a legacy fallback.
  databaseUrl: process.env.DATABASE_URL || process.env.DATABASE_FILE || '',

  // --- Provider enablement + credentials (server-only) -----------------
  audius: {
    enabled: bool(process.env.AUDIOUS_ENABLED, true),
    apiKey: process.env.AUDIUS_API_KEY || '',
    apiSecret: process.env.AUDIUS_API_SECRET || '',
    baseUrl: audiusBase,
  },
  jamendo: {
    enabled: bool(process.env.JAMENDO_ENABLED, true),
    clientId: process.env.JAMENDO_CLIENT_ID || '',
    baseUrl: jamendoBase,
  },
  youtube: {
    enabled: bool(process.env.YOUTUBE_ENABLED, true),
    apiKey: process.env.YOUTUBE_API_KEY || '',
    // Optional Google OAuth for user-authorized YouTube features. Not needed
    // for anonymous discovery (API key alone suffices).
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  },
  spotify: {
    enabled: bool(process.env.SPOTIFY_ENABLED, true),
    clientId: process.env.SPOTIFY_CLIENT_ID || '',
    clientSecret: process.env.SPOTIFY_CLIENT_SECRET || '',
    // Required only for account sync (PKCE). Catalogue search works without.
    redirectUri: process.env.SPOTIFY_REDIRECT_URI || '',
    // Enable user account sync (Authorization Code + PKCE). Off by default.
    oauthEnabled: bool(process.env.SPOTIFY_OAUTH_ENABLED, false),
    // Minimum scope: top tracks + private profile only.
    scope: process.env.SPOTIFY_SCOPE || 'user-top-read user-read-private',
    webPlayerBase: (process.env.SPOTIFY_WEB_PLAYER_BASE || 'https://open.spotify.com').replace(/\/$/, ''),
  },

  // --- Networking -----------------------------------------------------
  outboundTimeoutMs: Number(process.env.OUTBOUND_TIMEOUT_MS || 8000),
  maxRetries: Number(process.env.MAX_RETRIES || 2),

  // --- Cache TTLs (seconds) — kept short and provider-terms aware ------
  cache: {
    tracks: 60 * 60 * 24, // 24h normalized catalogue cache
    search: 60 * 15,      // 15min
    lyrics: 60 * 60 * 24, // 24h
  },
} as const

export type Config = typeof config

// Resolve the on-disk SQLite path from DATABASE_URL / DATABASE_FILE.
export function resolveDatabaseFile(): string {
  const raw = config.databaseUrl
  if (!raw) return new URL('./data/sonora.db', import.meta.url).pathname
  if (raw === ':memory:') return ':memory:'
  // Strip a `sqlite:` scheme prefix if present.
  return raw.startsWith('sqlite:') ? raw.slice('sqlite:'.length) : raw
}
