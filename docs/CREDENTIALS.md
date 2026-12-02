# SONORA — Provider Credential Management

All provider credentials are **server-side only**. They are never exposed to the
browser, React bundle, JavaScript, browser storage, or public API responses.
Never use `VITE_` prefixes for private credentials, and never commit `.env`
files containing real secrets.

## 1. Credential inventory

| Variable | Required? | Used by | Where to enter |
|---|---|---|---|
| `SESSION_SECRET` | **Yes** (production) | Signs guest/session tokens (HMAC-SHA256) | Backend env / hosting dashboard |
| `TOKEN_ENCRYPTION_KEY` | **Yes** (production) | Encrypts OAuth (Spotify) tokens at rest (AES-256-GCM) | Backend env / hosting dashboard |
| `TOKEN_ENCRYPTION_KEY_PREVIOUS` | Optional | Previous encryption key, kept only during key rotation | Backend env / hosting dashboard |
| `DATABASE_URL` | Recommended | SQLite path (`sqlite:./server/data/sonora.db`, a path, or `:memory:`) | Backend env |
| `AUDIUS_API_KEY` | Optional | Audius (attribution/quota; API is open) | Backend env |
| `AUDIUS_API_SECRET` | Optional | Audius authenticated/admin endpoints only | Backend env |
| `JAMENDO_CLIENT_ID` | **Yes** (Jamendo) | Jamendo API | Backend env |
| `YOUTUBE_API_KEY` | **Yes** (YouTube) | YouTube Data API v3 discovery | Backend env |
| `GOOGLE_CLIENT_ID` | Optional | YouTube user-authorized features (OAuth) | Backend env |
| `GOOGLE_CLIENT_SECRET` | Optional | YouTube user-authorized features (OAuth) | Backend env |
| `SPOTIFY_CLIENT_ID` | **Yes** (Spotify) | Spotify Web API (Client Credentials) | Backend env |
| `SPOTIFY_CLIENT_SECRET` | **Yes** (Spotify) | Spotify Web API (Client Credentials) | Backend env |
| `SPOTIFY_REDIRECT_URI` | Optional | Spotify account sync (PKCE) | Backend env |

### Separate keys: `SESSION_SECRET` vs `TOKEN_ENCRYPTION_KEY`

These are **independent** secrets with distinct purposes:

- **`SESSION_SECRET`** signs guest/session tokens (HMAC-SHA256) and signs the
  PKCE OAuth state. Generate with `openssl rand -hex 32`.
- **`TOKEN_ENCRYPTION_KEY`** encrypts Spotify OAuth tokens at rest
  (AES-256-GCM). It is a **base64-encoded 32-byte raw key**. Generate with
  `openssl rand -base64 32`.

Separating them means rotating session signing never invalidates encrypted
tokens, and rotating the encryption key never forces a session re-issue. Both are
**validated at production startup** — startup fails fast if either is missing or
malformed. **No hardcoded fallback** exists for either.

## 2. Required vs. optional

**Required to function** (when the provider is enabled):
- `JAMENDO_CLIENT_ID`, `YOUTUBE_API_KEY`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`
- `SESSION_SECRET` and `TOKEN_ENCRYPTION_KEY` in production
- `DATABASE_URL` (or it defaults to a local SQLite file)

**Can be omitted:**
- `AUDIUS_API_KEY` / `AUDIUS_API_SECRET` — Audius is an open API; the key is
  for attribution/quota, the secret only for admin endpoints.
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` — only needed for user-authorized
  YouTube features; anonymous discovery uses `YOUTUBE_API_KEY` alone.
- `SPOTIFY_REDIRECT_URI` — only needed for Spotify account sync; catalogue
  search uses Client Credentials without it.
- `TOKEN_ENCRYPTION_KEY_PREVIOUS` — only needed during an active key rotation.

## 3. Where each credential must be entered

Exclusively in **server-side environment variables** — the backend hosting
dashboard or a secure environment-variable manager. They are read by
`server/config.ts` and used only by server-side adapters. The `.env.example`
file contains placeholders only (no real secrets) and is safe to commit.

## 4. Which integrations work without user OAuth

- **Audius** — open API, no OAuth.
- **Jamendo** — `client_id` only, no user OAuth.
- **YouTube** — `YOUTUBE_API_KEY` only, anonymous discovery (no OAuth).
- **Spotify** — Client Credentials for catalogue search/metadata (no user OAuth).

## 5. Which integrations require account authorization

- **Spotify account features** (top tracks, library sync) — **Authorization
  Code + PKCE**. Enabled with `SPOTIFY_OAUTH_ENABLED=true` and
  `SPOTIFY_REDIRECT_URI`. The PKCE verifier is kept server-side; tokens are
  encrypted at rest and refreshed automatically.
- **YouTube user-authorized features** (if extended beyond anonymous discovery)
  — **Google OAuth** via `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.

## 6. Encrypted token key rotation

Tokens are tagged with a **key fingerprint** — a short SHA-256 hash of the exact
key material that encrypted them. This lets the system precisely identify which
key encrypted each token, so rotation re-encrypts only the tokens that need it.

**Rotation procedure:**

1. Generate a new key: `openssl rand -base64 32`
2. Set the **new** key as `TOKEN_ENCRYPTION_KEY` and the **old** key as
   `TOKEN_ENCRYPTION_KEY_PREVIOUS`.
3. Restart the backend. Startup logs a `KEY ROTATION in progress` warning.
   The previous key is used only to **decrypt** old tokens; new tokens are
   encrypted with the current key.
4. Run the rotation to re-encrypt all stored tokens with the current key:
   ```bash
   node server/scripts/rotate-tokens.mjs
   ```
   (or call `rotateEncryptedTokens()` from a one-off script). It reports
   `{ scanned, reencrypted, failed }`.
5. After re-encryption, **remove** `TOKEN_ENCRYPTION_KEY_PREVIOUS` and restart.
   Tokens are now all encrypted with the current key; the previous key is no
   longer needed.

`planKeyRotation()` returns the current rotation state and step-by-step guidance
at any time.

## 7. Spotify disconnect / logout

`DELETE /api/me/spotify` (scoped to the current user) performs a full disconnect:

1. **Revokes** the user's Spotify access and refresh tokens at Spotify's token
   revocation endpoint (best-effort — a failed revoke still removes tokens from
   our DB).
2. **Deletes** the user's encrypted `spotify_tokens` row from the database.
3. **Clears** the `sonora_oauth_bind` session-binding cookie.

All operations are scoped to the resolved current user's id, so **another user's
tokens are never affected**. Disconnecting a user with no tokens is a safe
no-op.

## 8. Spotify OAuth browser binding

The OAuth flow is bound to the **initiating browser session**:

- When the browser calls `/api/spotify/authorize`, the server generates a
  short-lived (10 min) random **session-binding** value and sets it as an
  `HttpOnly; SameSite=Lax` cookie (`sonora_oauth_bind`).
- The session-binding hash and the initiating user's id are bound into the
  **HMAC-signed** PKCE state, so they are tamper-proof across the redirect.
- On `/api/spotify/callback`, the server validates:
  - the **state signature** (HMAC, constant-time compare),
  - the **session-binding cookie** matches the value recorded at authorize time
    (browser-session continuity),
  - the **PKCE verifier** is valid and **not already used** (one-time use — the
    entry is consumed on first read, so a reused state is rejected).
- Invalid, expired, reused, or mismatched callbacks are **rejected** with
  `BAD_STATE` / session-binding errors and never exchange tokens.
- After a successful exchange, the session-binding cookie is cleared.

## 9. Security guarantees implemented

- **Startup validation** — `logCredentialDiagnostics()` runs at boot and prints a
  clear, redacted per-provider report (presence only, never values).
  `validateTokenKeys()` validates `TOKEN_ENCRYPTION_KEY` / `_PREVIOUS` format
  (base64, exactly 32 bytes).
- **Strict mode** — `STRICT_CREDENTIALS=true` makes startup **fail fast** if a
  required credential, `SESSION_SECRET`, or `TOKEN_ENCRYPTION_KEY` is missing.
- **Secret redaction** — `redact()` masks any credential before it could reach
  logs or a response.
- **No leaks** — `/api/credentials` and `/api/status` report presence/availability
  only. Verified: no credential-shaped strings appear in any API response.
- **Rate limiting** — per-IP token-bucket (`RATE_LIMIT_PER_MINUTE`, default 180),
  returns `429` with `Retry-After`.
- **HTTPS** — `FORCE_HTTPS=true` redirects plain HTTP → HTTPS; `TRUST_PROXY=true`
  honors `X-Forwarded-*` behind a TLS-terminating proxy.
- **OAuth security** — Spotify uses Authorization Code **+ PKCE** (S256); the
  verifier is stored server-side in a short-lived signed-state store, never sent
  to the browser. Browser-session binding via HttpOnly cookie. Tokens are
  **encrypted at rest** (AES-256-GCM with the dedicated `TOKEN_ENCRYPTION_KEY`)
  and **auto-refreshed** before expiry. Encryption is **fail-closed** with **no
  hardcoded fallback key**.
- **Minimum permissions** — Spotify scope is limited to `user-top-read
  user-read-private`. No playback scope is requested.
- **Provider isolation** — a missing/invalid credential for one provider never
  breaks the others; the provider simply reports unavailable.

## 10. Verifying configuration

```bash
# Live check of what the backend sees (presence only, no values):
curl http://localhost:3000/api/credentials

# Per-provider reachability:
curl http://localhost:3000/api/health
```

If a provider shows `missing required: <NAME>`, set that variable in the
backend environment and restart.
