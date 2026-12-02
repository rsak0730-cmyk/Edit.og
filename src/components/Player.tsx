import { useEffect, useState } from 'react'
import { ChevronDown, Heart, ListMusic, Pause, Play, Repeat2, Shuffle, SkipBack, SkipForward, Volume2, X } from 'lucide-react'
import type { Track } from '../types/music'
import { GlassSurface } from './GlassSurface'
import { crystalGlass } from '../graphics/materials/types'

export default function Player({ track, playing, onToggle, onClose, onNext, onPrev, liked, onLike, onQueue }: {
  track: Track | null
  playing: boolean
  onToggle: () => void
  onClose: () => void
  onNext: () => void
  onPrev: () => void
  liked: boolean
  onLike: () => void
  onQueue: () => void
}) {
  const [progress, setProgress] = useState(28)
  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => setProgress((p) => (p >= 100 ? 0 : p + 0.12)), 1000)
    return () => clearInterval(timer)
  }, [playing, track?.id])
  if (!track) return null
  const duration = `${Math.floor(track.duration / 60)}:${String(track.duration % 60).padStart(2, '0')}`
  return (
    <div className="player-overlay">
      <div className="player-backdrop" style={{ backgroundImage: `url(${track.artwork})` }} />
      <div className="player-top">
        <button className="icon-button" onClick={onClose}><ChevronDown /></button>
        <span>NOW PLAYING</span>
        <button className="icon-button" onClick={onQueue}><ListMusic /></button>
      </div>
      <GlassSurface id="glass-player" material={crystalGlass} className="player-content">
        <div className="player-art-wrap"><img src={track.artwork} alt="" className="player-art" /></div>
        <div className="player-meta">
          <div><h2>{track.title}</h2><p>{track.artist}</p></div>
          <button className={`icon-button ${liked ? 'liked' : ''}`} onClick={onLike}><Heart fill={liked ? 'currentColor' : 'none'} /></button>
        </div>
        <div className="progress-area">
          <input aria-label="Track progress" type="range" min="0" max="100" value={progress} onChange={(e) => setProgress(Number(e.target.value))} style={{ '--progress': `${progress}%` } as React.CSSProperties} />
          <div><span>1:04</span><span>{duration}</span></div>
        </div>
        <div className="player-controls">
          <button className="icon-button"><Shuffle /></button>
          <button className="icon-button" onClick={onPrev}><SkipBack fill="currentColor" /></button>
          <button className="big-play" onClick={onToggle}>{playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}</button>
          <button className="icon-button" onClick={onNext}><SkipForward fill="currentColor" /></button>
          <button className="icon-button"><Repeat2 /></button>
        </div>
        <div className="player-bottom">
          <span className="provider-tag">{track.provider}</span>
          <div><Volume2 size={16} /><div className="volume-line" /></div>
          <button className="icon-button" onClick={onQueue}><ListMusic /></button>
        </div>
      </GlassSurface>
      <button className="player-close" onClick={onClose}><X size={16} /> Close player</button>
    </div>
  )
}
