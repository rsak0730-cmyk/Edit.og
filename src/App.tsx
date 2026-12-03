import { useCallback, useEffect, useMemo, useState } from 'react'
import { AudioLines, Bell, ChevronRight, Compass, Disc3, Heart, Home, Library, ListMusic, Music2, Play, Plus, Search, Settings2, Sparkles, Volume2, X } from 'lucide-react'
import type { Playlist, SearchType, Track } from './types/music'
import { demoHome, demoPlaylists, demoTracks } from './data/demo'
import { musicApi } from './services/musicApi'
import Artwork from './components/Artwork'
import TrackRow from './components/TrackRow'
import Player from './components/Player'
import GlassEngine from './components/GlassEngine'
import { GlassSurface } from './components/GlassSurface'
import { GlassDock } from './components/GlassDock'
import { AppearanceStudio } from './components/AppearanceStudio'
import { useSettings } from './lib/settings'
import { useAppearance } from './lib/useAppearance'
import { useArtAccents } from './lib/useArtAccents'
import { useOptical } from './graphics/context/OpticalContext'
import { clearGlass, smokedGlass, crystalGlass, holographicGlass, liquidChrome, frostedCrystal } from './graphics/materials/types'

type Page = 'Home' | 'Search' | 'Explore' | 'Favorites' | 'Library' | 'Settings'
const nav: { name: Page; icon: typeof Home }[] = [
  { name: 'Home', icon: Home },
  { name: 'Search', icon: Search },
  { name: 'Explore', icon: Compass },
  { name: 'Favorites', icon: Heart },
  { name: 'Library', icon: Library },
]

// Nav order for direction detection (forward = higher index, back = lower).
const navOrder: Page[] = ['Home', 'Search', 'Explore', 'Favorites', 'Library', 'Settings']

function App() {
  const { settings, patch } = useSettings()
  const { setRunning, setLevel } = useOptical()

  const [page, setPage] = useState<Page>('Home')
  const [dir, setDir] = useState<'forward' | 'back'>('forward')
  const [home, setHome] = useState(demoHome)
  const [playlists, setPlaylists] = useState<Playlist[]>(demoPlaylists)
  const [current, setCurrent] = useState<Track | null>(null)
  const [playing, setPlaying] = useState(false)
  const [playerOpen, setPlayerOpen] = useState(false)
  const [queueOpen, setQueueOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Track[]>([])
  const [filter, setFilter] = useState<SearchType>('all')
  const [liked, setLiked] = useState<string[]>(['d1', 'd4'])
  const [toast, setToast] = useState('')

  // Artwork accent colours feed the renderer scene (tinted ~40% in light themes).
  const artAccents = useArtAccents(current?.artwork ?? null)
  // Single place that writes data-theme / data-glass and pushes scene colour to
  // the OpticalEngine.
  useAppearance(settings, artAccents)

  // Glass on/off is live state: switching off stops the renderer, switching back
  // on restarts it. Not read once at boot.
  useEffect(() => {
    setRunning(settings.glass !== 'off')
  }, [settings.glass, setRunning])

  // Quality is live too: changing it re-profiles the renderer immediately.
  useEffect(() => {
    setLevel(settings.quality)
  }, [settings.quality, setLevel])

  useEffect(() => {
    musicApi.home().then(setHome)
    musicApi.playlists().then(setPlaylists)
  }, [])

  useEffect(() => {
    if (page !== 'Search') return
    const timer = setTimeout(() => {
      if (query.trim()) musicApi.search(query, filter).then(setResults)
      else setResults([])
    }, 250)
    return () => clearTimeout(timer)
  }, [query, filter, page])

  const allTracks = useMemo(
    () => [...home.trending, ...home.recentlyPlayed, ...demoTracks].filter((t, i, a) => a.findIndex((x) => x.id === t.id) === i),
    [home],
  )
  const favorites = allTracks.filter((t) => liked.includes(t.id))

  const play = (track: Track) => {
    if (!track.playable) {
      setToast(`${track.provider} playback opens through its official player when connected.`)
      setTimeout(() => setToast(''), 3200)
      return
    }
    setCurrent(track)
    setPlaying(true)
  }
  const toggleLike = (track: Track) => {
    const active = liked.includes(track.id)
    setLiked((old) => (active ? old.filter((id) => id !== track.id) : [...old, track.id]))
    musicApi.favorite(track.id, !active)
  }
  const next = () => {
    if (!current) return
    const idx = allTracks.findIndex((t) => t.id === current.id)
    play(allTracks[(idx + 1) % allTracks.length])
  }
  const prev = () => {
    if (!current) return
    const idx = allTracks.findIndex((t) => t.id === current.id)
    play(allTracks[(idx - 1 + allTracks.length) % allTracks.length])
  }

  // Navigate with direction for the slide animation.
  const go = useCallback((next: Page) => {
    setPage((cur) => {
      if (next === cur) return cur
      const from = navOrder.indexOf(cur)
      const to = navOrder.indexOf(next)
      setDir(to >= from ? 'forward' : 'back')
      return next
    })
  }, [])

  // Space bar toggles play/pause, but is ignored when focus is on a
  // button/link/role=button/input so it never hijacks those controls.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      const el = document.activeElement as HTMLElement | null
      const interactive =
        el &&
        (el.tagName === 'BUTTON' ||
          el.tagName === 'A' ||
          el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.getAttribute('role') === 'button')
      if (interactive || el?.isContentEditable) return
      if (!current) return
      e.preventDefault()
      setPlaying((p) => !p)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [current])

  const titleText =
    page === 'Home' ? 'Your sound, your space'
      : page === 'Search' ? 'Find your frequency'
        : page === 'Explore' ? 'Explore the sound'
          : page === 'Favorites' ? 'Your favorites'
            : page === 'Library' ? 'Your library'
              : 'Appearance'

  const SectionTitle = ({ title, sub }: { title: string; sub?: string }) => (
    <div className="section-heading">
      <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
      <button className="text-link" onClick={() => go('Explore')}>See all <ChevronRight size={15} /></button>
    </div>
  )

  const TrackGrid = ({ tracks }: { tracks: Track[] }) => (
    <div className="track-grid">
      {tracks.map((t) => (
        <article className="music-card" key={t.id}>
          <div className="card-art">
            <Artwork track={t} size="lg" onPlay={() => play(t)} />
            <button className="card-play" onClick={() => play(t)} aria-label={`Play ${t.title}`}><Play size={18} fill="currentColor" /></button>
          </div>
          <strong>{t.title}</strong>
          <small>{t.artist}</small>
        </article>
      ))}
    </div>
  )

  const renderHome = () => (
    <>
      <section className="hero-panel optical-panel">
        <GlassSurface id="glass-hero" material={crystalGlass} className="hero-glass">
          <div className="hero-copy">
            <span className="eyebrow"><span className="eyebrow-dot" /> YOUR DAILY SOUNDTRACK</span>
            <h2>Find the music<br />that <em>moves</em> you.</h2>
            <p>A world of independent sounds, thoughtfully brought together.</p>
            <button className="primary-button" onClick={() => play(home.featured[0] || demoTracks[0])}><Play size={16} fill="currentColor" /> Start listening</button>
          </div>
          <div className="hero-visual">
            <div className="hero-orb orb-one" />
            <div className="hero-orb orb-two" />
            <div className="hero-disc"><Disc3 size={92} strokeWidth={0.8} /></div>
            <div className="hero-note note-a"><AudioLines size={19} /></div>
            <div className="hero-note note-b"><Music2 size={17} /></div>
          </div>
          <div className="hero-index">01 <span /> 04</div>
        </GlassSurface>
      </section>
      <section>
        <SectionTitle title="Made for your moment" sub="Handpicked sounds for wherever you are." />
        <div className="playlist-grid">
          {home.madeForYou.map((p) => (
            <GlassSurface key={p.id} id={`glass-pl-${p.id}`} material={holographicGlass} className="playlist-card">
              <img src={p.artwork} alt="" />
              <span><strong>{p.name}</strong><small>{p.description}</small></span>
              <Play size={18} className="playlist-play" />
            </GlassSurface>
          ))}
        </div>
      </section>
      <section>
        <SectionTitle title="Recently played" sub="Pick up right where you left off." />
        <TrackGrid tracks={home.recentlyPlayed} />
      </section>
      <section>
        <SectionTitle title="On the radar" sub="Fresh finds from independent creators." />
        <div className="track-list">
          {home.trending.map((t) => (
            <TrackRow key={t.id} track={t} active={current?.id === t.id} liked={liked.includes(t.id)} onPlay={() => play(t)} onLike={() => toggleLike(t)} />
          ))}
        </div>
      </section>
    </>
  )

  const renderSearch = () => (
    <>
      <GlassSurface id="glass-search" material={clearGlass} className="search-box">
        <Search size={20} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Songs, artists, albums, moods..." autoFocus />
        <button onClick={() => setQuery('')} aria-label="Clear search"><X size={17} /></button>
      </GlassSurface>
      <div className="filter-row">
        {(['all', 'tracks', 'artists', 'albums', 'playlists'] as SearchType[]).map((f) => (
          <button key={f} className={filter === f ? 'filter-active' : ''} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f[0].toUpperCase() + f.slice(1)}</button>
        ))}
      </div>
      {query ? (
        <>
          <SectionTitle title="Search results" sub={`${results.length} tracks found across connected sources.`} />
          <div className="track-list">
            {results.map((t) => (
              <TrackRow key={t.id} track={t} liked={liked.includes(t.id)} onPlay={() => play(t)} onLike={() => toggleLike(t)} />
            ))}
          </div>
        </>
      ) : (
        <>
          <SectionTitle title="Browse by mood" sub="Follow a feeling, find a sound." />
          <div className="mood-grid">
            {['Electronic', 'Indie', 'Chill', 'Ambient', 'Acoustic', 'Alternative'].map((m, i) => (
              <GlassSurface key={m} id={`glass-mood-${m}`} material={frostedCrystal} className={`mood-tile mood-${i + 1}`}>
                <span>{m}</span>
                <AudioLines size={25} />
              </GlassSurface>
            ))}
          </div>
          <SectionTitle title="Popular right now" />
          <TrackGrid tracks={home.trending.slice(0, 4)} />
        </>
      )}
    </>
  )

  const renderExplore = () => (
    <>
      <section className="explore-banner">
        <div><span className="eyebrow">CURATED FOR THE CURIOUS</span><h2>Go beyond<br /><em>the familiar.</em></h2><p>Discover independent artists and sounds worth keeping.</p></div>
        <div className="explore-art"><img src={demoTracks[5].artwork} alt="Abstract album artwork" /></div>
      </section>
      <SectionTitle title="Explore by mood" sub="A new direction starts with a feeling." />
      <div className="mood-grid">
        {['Electronic', 'Indie', 'Chill', 'Ambient', 'Acoustic', 'Alternative'].map((m, i) => (
          <GlassSurface key={m} id={`glass-explore-${m}`} material={holographicGlass} className={`mood-tile mood-${i + 1}`}>
            <span>{m}</span>
            <AudioLines size={25} />
          </GlassSurface>
        ))}
      </div>
      <SectionTitle title="Trending discoveries" />
      <TrackGrid tracks={home.trending} />
    </>
  )

  const renderFavorites = () => (
    <>
      <SectionTitle title="Saved for later" sub={`${favorites.length} tracks in your collection.`} />
      {favorites.length ? (
        <div className="track-list">
          {favorites.map((t) => (
            <TrackRow key={t.id} track={t} liked onPlay={() => play(t)} onLike={() => toggleLike(t)} />
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <Heart size={34} />
          <h3>Your favorites live here</h3>
          <p>Save the tracks you love and find them again anytime.</p>
        </div>
      )}
    </>
  )

  const renderLibrary = () => (
    <>
      <div className="library-actions">
        <button className="primary-button"><Plus size={16} /> Create playlist</button>
        <button className="secondary-button"><Settings2 size={16} /> Sort</button>
      </div>
      <SectionTitle title="Your playlists" sub="Your collections, all in one place." />
      <div className="library-grid">
        {playlists.map((p) => (
          <GlassSurface key={p.id} id={`glass-lib-${p.id}`} material={smokedGlass} className="library-card">
            <img src={p.artwork} alt="" />
            <strong>{p.name}</strong>
            <small>{p.trackCount} tracks · Playlist</small>
          </GlassSurface>
        ))}
      </div>
      <SectionTitle title="Recently added" />
      <div className="track-list">
        {home.recentlyPlayed.map((t) => (
          <TrackRow key={t.id} track={t} liked={liked.includes(t.id)} onPlay={() => play(t)} onLike={() => toggleLike(t)} />
        ))}
      </div>
    </>
  )

  const renderSettings = () => (
    <div className="settings-page">
      <div className="page-title">
        <div>
          <span className="eyebrow">YOUR SPACE</span>
          <h1>Appearance</h1>
        </div>
      </div>
      <div className="settings-card">
        <AppearanceStudio settings={settings} onSettings={patch} />
      </div>
      <div className="settings-card">
        <div className="setting">
          <div className="setting__text">
            <p className="setting__label">Glass</p>
            <p className="setting__hint">Full WebGL optical rendering, a lite mode, or stopped entirely.</p>
          </div>
          <div className="segmented segmented--sm" role="radiogroup" aria-label="Glass">
            {(['on', 'lite', 'off'] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={settings.glass === value}
                data-active={settings.glass === value || undefined}
                onClick={() => patch({ glass: value })}
              >
                {value === 'on' ? 'On' : value === 'lite' ? 'Lite' : 'Off'}
              </button>
            ))}
          </div>
        </div>
        <div className="setting">
          <div className="setting__text">
            <p className="setting__label">Quality</p>
            <p className="setting__hint">Render resolution and effect level. Lower saves battery on mobile.</p>
          </div>
          <div className="segmented segmented--sm" role="radiogroup" aria-label="Quality">
            {(['low', 'medium', 'high'] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={settings.quality === value}
                data-active={settings.quality === value || undefined}
                onClick={() => patch({ quality: value })}
              >
                {value[0].toUpperCase() + value.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )

  // Keyed by page + direction so every navigation mounts a fresh route element
  // and the slide animation plays. fill-mode is `backwards` (see themes.css), so
  // no transform is left pinned on the wrapper after the animation ends.
  const renderPage = () => {
    if (page === 'Home') return renderHome()
    if (page === 'Search') return renderSearch()
    if (page === 'Explore') return renderExplore()
    if (page === 'Favorites') return renderFavorites()
    if (page === 'Library') return renderLibrary()
    return renderSettings()
  }

  return (
    <GlassEngine>
      <div className="app-shell optical-shell">
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-mark"><AudioLines size={22} /></div>
            <span>sonora<span className="brand-period">.</span></span>
          </div>
          <div className="sidebar-label">DISCOVER</div>
          <nav>
            {nav.map(({ name, icon: Icon }) => (
              <button key={name} className={page === name ? 'side-active' : ''} onClick={() => go(name)}><Icon size={18} />{name}</button>
            ))}
          </nav>
          <div className="sidebar-label collection-label">YOUR COLLECTION</div>
          <button className="side-collection" onClick={() => go('Library')}><ListMusic size={17} /> Playlists</button>
          <button className="side-collection" onClick={() => go('Favorites')}><Heart size={17} /> Liked songs</button>
          <div className="sidebar-bottom">
            <div className="upgrade-card">
              <Sparkles size={17} />
              <strong>Make room for more.</strong>
              <small>Discover something unexpected.</small>
              <button onClick={() => go('Explore')}>Explore music <ChevronRight size={14} /></button>
            </div>
            <button className="profile-button" onClick={() => go('Settings')}>
              <div className="profile-avatar">S</div>
              <span><strong>Your space</strong><small>Guest account</small></span>
              <Settings2 size={17} />
            </button>
          </div>
        </aside>
        <main className="main-area">
          <header className="topbar">
            <div className="breadcrumb"><span>SONORA</span><ChevronRight size={14} /><strong>{page.toUpperCase()}</strong></div>
            <div className="top-actions">
              <button className="icon-button notification-button" aria-label="Notifications"><Bell size={18} /><i /></button>
              <div className="top-avatar">S</div>
            </div>
          </header>
          <div className="page-content">
            <div className="page-title">
              <div>
                <span className="eyebrow">{page === 'Home' ? 'GOOD MUSIC, GOOD COMPANY' : page === 'Settings' ? 'YOUR SPACE' : 'YOUR PERSONAL MUSIC SPACE'}</span>
                <h1>{titleText}<span>.</span></h1>
              </div>
              {page === 'Home' && <div className="greeting-chip"><span className="live-dot" /> YOUR SOUND IS ON</div>}
            </div>
            <div className="route" data-dir={dir} key={`${page}-${dir}`}>
              {renderPage()}
              <footer className="footer">
                <span>SONORA © 2026</span>
                <span>Independent sound. Open possibilities.</span>
                <span>Music is better shared.</span>
              </footer>
            </div>
          </div>
        </main>
        {current && (
          <GlassSurface id="glass-mini" material={liquidChrome} className="mini-player" active={playing}>
            <button className="mini-track" onClick={() => setPlayerOpen(true)}>
              <img src={current.artwork} alt="" />
              <span><strong>{current.title}</strong><small>{current.artist}</small></span>
            </button>
            <div className="mini-center">
              <button className="icon-button mini-secondary" onClick={prev}><ChevronRight className="reverse-icon" size={17} /></button>
              <button className="mini-play" onClick={() => setPlaying(!playing)}>{playing ? <span className="pause-symbol" /> : <Play size={15} fill="currentColor" />}</button>
              <button className="icon-button mini-secondary" onClick={next}><ChevronRight size={17} /></button>
            </div>
            <div className="mini-right">
              <span className="provider-tag">{current.provider}</span>
              <button className={`icon-button ${liked.includes(current.id) ? 'liked' : ''}`} onClick={() => toggleLike(current)}><Heart size={17} fill={liked.includes(current.id) ? 'currentColor' : 'none'} /></button>
              <button className="icon-button" onClick={() => setPlayerOpen(true)}><Volume2 size={17} /></button>
            </div>
            <div className="mini-progress"><span /></div>
          </GlassSurface>
        )}
        <GlassDock
          items={nav.map(({ name, icon: Icon }) => ({
            id: name,
            label: name,
            icon: <Icon size={19} strokeWidth={page === name ? 2.2 : 1.7} />,
            onClick: () => go(name),
          }))}
          activeId={page}
        />
        {playerOpen && (
          <Player
            track={current}
            playing={playing}
            onToggle={() => setPlaying(!playing)}
            onClose={() => setPlayerOpen(false)}
            onNext={next}
            onPrev={prev}
            liked={current ? liked.includes(current.id) : false}
            onLike={() => current && toggleLike(current)}
            onQueue={() => { setPlayerOpen(false); setQueueOpen(true) }}
          />
        )}
        {queueOpen && (
          <div className="drawer-scrim sheet-scrim" onClick={() => setQueueOpen(false)}>
            <div className="queue-drawer sheet" onClick={(e) => e.stopPropagation()}>
              <div className="drawer-head">
                <div><span className="eyebrow">UP NEXT</span><h2>Your queue</h2></div>
                <button className="icon-button" onClick={() => setQueueOpen(false)}><X /></button>
              </div>
              {allTracks.slice(0, 8).map((t) => (
                <TrackRow key={t.id} track={t} active={current?.id === t.id} liked={liked.includes(t.id)} onPlay={() => { play(t); setQueueOpen(false) }} onLike={() => toggleLike(t)} />
              ))}
            </div>
          </div>
        )}
        {toast && <div className="toast">{toast}</div>}
      </div>
    </GlassEngine>
  )
}

export default App
