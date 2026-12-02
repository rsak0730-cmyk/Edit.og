// Authentication helpers. Guest-first: a guest is identified by an opaque
// token in the X-Guest-Id header (or Authorization Bearer). No fake login UI.
// For Spotify account sync we issue our own server session token bound to the
// user record; Spotify's own OAuth token is stored server-side only.

import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto'
import { config } from './config.ts'
import { findOrCreateGuest, getUserByToken, createSession, type UserRow } from './db.ts'

export function signToken(payload: string): string {
  const sig = createHmac('sha256', config.sessionSecret).update(payload).digest('hex')
  return `${payload}.${sig}`
}

export function verifyToken(token: string): string | null {
  const [payload, sig] = token.split('.')
  if (!payload || !sig) return null
  const expected = createHmac('sha256', config.sessionSecret).update(payload).digest('hex')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  return payload
}

export function newGuestId(): string {
  return randomBytes(18).toString('hex')
}

// Resolve the user for a request. Accepts Authorization Bearer or X-Guest-Id.
export function resolveUser(headers: Headers): UserRow {
  const auth = headers.get('authorization') || ''
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  const guestId = headers.get('x-guest-id') || ''
  const rawToken = bearer || guestId
  if (!rawToken) {
    // Anonymous visitor: mint a guest id so the client can persist state.
    return findOrCreateGuest(newGuestId())
  }
  const verified = verifyToken(rawToken)
  if (verified) {
    const user = getUserByToken(verified)
    if (user) return user
  }
  // Treat any opaque value as a guest id (client-generated UUIDs are fine).
  return findOrCreateGuest(rawToken)
}

export function issueSession(userId: string): string {
  const payload = randomBytes(24).toString('hex')
  const token = signToken(payload)
  createSession(userId, token)
  return token
}
