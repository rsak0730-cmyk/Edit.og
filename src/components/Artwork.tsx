import { Play } from 'lucide-react'
import type { Track } from '../types/music'
export default function Artwork({ track, size = 'md', onPlay }: { track: Track; size?: 'sm'|'md'|'lg'; onPlay?: () => void }) {
  return <button className={`artwork artwork-${size}`} onClick={onPlay} aria-label={`Play ${track.title}`}>
    <img src={track.artwork} alt={`${track.album || track.title} artwork`} loading="lazy" />
    {onPlay && <span className="artwork-play"><Play size={18} fill="currentColor" /></span>}
  </button>
}