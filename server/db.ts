// SQLite data layer using Node's built-in node:sqlite.
// Only permitted metadata, user preferences, playlists, favorites and provider
// identifiers are stored. NO third-party audio files are ever stored.

import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { resolveDatabaseFile } from './config.ts'

let db: DatabaseSync

export function getDb(): DatabaseSync {
  if (db) return db
  const file = resolveDatabaseFile()
  if (file !== ':memory:') {
    mkdirSync(dirname(file), { recursive: true })
  }
  db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA foreign_keys = ON;')
  runMigrations(db)
  return db
}

function runMigrations(d: DatabaseSync): void {
  d.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      username      TEXT NOT NULL UNIQUE,
      display_name  TEXT,
      is_guest      INTEGER NOT NULL DEFAULT 0,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token      TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS playlists (
      id          TEXT PRIMARY KEY,
      user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name        TEXT NOT NULL,
      description TEXT,
      artwork     TEXT,
      is_system   INTEGER NOT NULL DEFAULT 0,
      position    INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS playlist_tracks (
      playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
      track_id    TEXT NOT NULL,
      position    INTEGER NOT NULL DEFAULT 0,
      added_at    TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (playlist_id, track_id)
    );

    CREATE TABLE IF NOT EXISTS favorites (
      user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      track_id  TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, track_id)
    );

    CREATE TABLE IF NOT EXISTS recent_plays (
      user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      track_id  TEXT NOT NULL,
      played_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, track_id)
    );

    -- Normalized provider metadata cache. Stores only metadata + identifiers,
    -- never audio. Lets search/home stay fast and resilient to provider outages.
    CREATE TABLE IF NOT EXISTS provider_tracks (
      provider      TEXT NOT NULL,
      provider_id   TEXT NOT NULL,
      title         TEXT NOT NULL,
      artist        TEXT,
      artist_id     TEXT,
      album         TEXT,
      artwork       TEXT,
      duration      INTEGER,
      stream_url    TEXT,
      external_url  TEXT,
      playable      INTEGER NOT NULL,
      explicit      INTEGER,
      mood          TEXT,
      license       TEXT,
      normalized_id TEXT NOT NULL,
      updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (provider, provider_id)
    );

    CREATE INDEX IF NOT EXISTS idx_provider_tracks_normalized ON provider_tracks(normalized_id);
    CREATE INDEX IF NOT EXISTS idx_provider_tracks_artist ON provider_tracks(artist);

    CREATE TABLE IF NOT EXISTS provider_status (
      provider    TEXT PRIMARY KEY,
      enabled     INTEGER NOT NULL,
      ok          INTEGER NOT NULL,
      message     TEXT,
      checked_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- OAuth tokens (encrypted at rest). Stores Spotify account tokens bound to
    -- a user so account sync works across sessions. Never stores audio.
    CREATE TABLE IF NOT EXISTS spotify_tokens (
      user_id              TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      access_token_enc     TEXT NOT NULL,
      refresh_token_enc    TEXT NOT NULL,
      expires_at           INTEGER NOT NULL,
      scope                TEXT,
      updated_at           TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)
}

export type UserRow = {
  id: string
  username: string
  display_name: string | null
  is_guest: number
  created_at: string
}

export type PlaylistRow = {
  id: string
  user_id: string
  name: string
  description: string | null
  artwork: string | null
  is_system: number
  position: number
  created_at: string
}

export function findOrCreateGuest(guestId: string): UserRow {
  const d = getDb()
  const existing = d.prepare('SELECT * FROM users WHERE id = ?').get(guestId) as UserRow | undefined
  if (existing) return existing
  d.prepare(
    'INSERT INTO users (id, username, display_name, is_guest) VALUES (?, ?, ?, 1)'
  ).run(guestId, `guest-${guestId.slice(0, 8)}`, 'Guest')
  return d.prepare('SELECT * FROM users WHERE id = ?').get(guestId) as UserRow
}

export function getUserByToken(token: string | undefined): UserRow | null {
  if (!token) return null
  const d = getDb()
  const row = d.prepare(
    "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > datetime('now')"
  ).get(token) as UserRow | undefined
  return row ?? null
}

export function createSession(userId: string, token: string, days = 30): void {
  const d = getDb()
  d.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, datetime('now', ?))")
    .run(token, userId, `+${days} days`)
}
