// Dev helper: seed two cached tracks (one playable Audius, one non-playable
// YouTube) so the stream redirect / capability paths can be exercised without
// live provider credentials. NOT used in production.
import { DatabaseSync } from 'node:sqlite'

const db = new DatabaseSync('server/data/sonora.db')

const stmt = db.prepare(`
  INSERT OR REPLACE INTO provider_tracks
    (provider, provider_id, title, artist, album, artwork, duration,
     stream_url, external_url, playable, explicit, mood, license, normalized_id, updated_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, datetime('now'))
`)

stmt.run('Audius', 'fake123', 'Test Track', 'Test Artist', null, 'http://x/art.jpg', 200,
  'https://api.audius.org/v1/tracks/fake123/stream', null, 1, 0, 'Chill', null, 'audius:fake123')

stmt.run('YouTube', 'vid999', 'YT Video', 'Channel', null, 'http://x/t.jpg', 300,
  null, 'https://www.youtube.com/watch?v=vid999', 0, 0, null, null, 'youtube:vid999')

console.log('seeded cached test tracks')
