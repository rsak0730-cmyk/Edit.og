import { Heart, MoreHorizontal, Play } from 'lucide-react'
import type { Track } from '../types/music'
import Artwork from './Artwork'
export default function TrackRow({ track, active, liked, onPlay, onLike }: { track: Track; active?: boolean; liked?: boolean; onPlay: () => void; onLike: () => void }) {
  return <div className={`track-row ${active ? 'is-active' : ''}`}>
    <button className="track-main" onClick={onPlay}>
      <Artwork track={track} size="sm" />
      <span className="track-copy"><strong>{track.title}</strong><small>{track.artist}{track.album ? ` · ${track.album}` : ''}</small></span>
      <span className="provider-tag">{track.provider}</span>
    </button>
    <button className={`icon-button like-button ${liked ? 'liked' : ''}`} onClick={onLike} aria-label={liked ? 'Remove from favorites' : 'Add to favorites'}><Heart size={17} fill={liked ? 'currentColor' : 'none'} /></button>
    <span className="track-duration">{Math.floor(track.duration/60)}:{String(track.duration%60).padStart(2,'0')}</span>
    <button className="icon-button more-button" aria-label="More options"><MoreHorizontal size={19}/></button>
  </div>
}