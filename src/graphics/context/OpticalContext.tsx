/**
 * OpticalContext — React context that provides the OpticalEngine instance to
 * glass components, and mounts the engine's WebGL2 canvas.
 *
 * The engine canvas is positioned fixed behind the app content with
 * pointer-events: none, so it renders optical visuals without blocking
 * interaction. If WebGL2 is unavailable, the engine is null and the app falls
 * back to CSS-only optical surfaces (graceful degradation, no crash).
 *
 * Context-loss recovery: the canvas is keyed by a generation counter. On
 * `webglcontextlost` the engine stops; the generation increments so React
 * remounts a fresh canvas, which rebuilds the engine and re-adopts any glass
 * surfaces that were already registered.
 *
 * The engine is exposed via state (not a bare ref) so consumers re-render when
 * it becomes available — this is what lets surfaces registered before the
 * engine exists be adopted once it starts.
 */

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { detectWebGL2, QualityManager } from '../engine/QualityManager'
import { OpticalEngine, type AccentColors, type SceneTheme } from '../engine/OpticalEngine'

type OpticalContextValue = {
  engine: OpticalEngine | null
  supported: boolean
  level: 'low' | 'medium' | 'high'
  setLevel: (level: 'low' | 'medium' | 'high') => void
  setRunning: (on: boolean) => void
  setSceneTheme: (theme: SceneTheme) => void
  setAccents: (accents: AccentColors) => void
}

const OpticalContext = createContext<OpticalContextValue>({
  engine: null,
  supported: false,
  level: 'low',
  setLevel: () => {},
  setRunning: () => {},
  setSceneTheme: () => {},
  setAccents: () => {},
})

export function useOptical(): OpticalContextValue {
  return useContext(OpticalContext)
}

export function OpticalProvider({ children }: { children: ReactNode }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Keying the canvas by `gen` remounts it on context-loss recovery, giving a
  // fresh WebGL context and a clean engine build.
  const [gen, setGen] = useState(0)
  const engineRef = useRef<OpticalEngine | null>(null)
  const [supported, setSupported] = useState(false)
  const [level, setLevelState] = useState<'low' | 'medium' | 'high'>('low')
  const [engine, setEngine] = useState<OpticalEngine | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const capability = detectWebGL2(canvas)
    if (!capability.supported || !capability.context) {
      setSupported(false)
      document.documentElement.classList.add('no-webgl')
      return
    }
    const qm = new QualityManager(capability)
    let eng: OpticalEngine
    try {
      eng = new OpticalEngine(canvas, qm)
    } catch (e) {
      console.warn('[optical] engine init failed, falling back:', e)
      setSupported(false)
      document.documentElement.classList.add('no-webgl')
      return
    }
    engineRef.current = eng
    setSupported(true)
    setEngine(eng)
    setLevelState(qm.level as 'low' | 'medium' | 'high')
    // Mark the renderer state on <html> so CSS can tell WebGL-drawn surfaces
    // apart from CSS fallbacks. (data-theme/data-glass are written only by
    // appearance.ts; this is the renderer-state attribute.)
    document.documentElement.dataset.glassRenderer = 'webgl'
    document.documentElement.classList.remove('no-webgl')

    const off = eng.onStateChange(({ level: lvl }) => setLevelState(lvl as 'low' | 'medium' | 'high'))
    eng.start()

    // Context-loss: stop, then remount a fresh canvas to rebuild the engine.
    const onContextLost = (e: Event) => {
      e.preventDefault()
      eng.handleContextLost()
      setGen((g) => g + 1)
    }
    const onContextRestored = () => {
      // The remounted canvas builds a fresh engine; nothing to restore here.
    }
    canvas.addEventListener('webglcontextlost', onContextLost)
    canvas.addEventListener('webglcontextrestored', onContextRestored)

    const onResize = () => eng.resize()
    const onVisibility = () => eng.handleVisibility()
    window.addEventListener('resize', onResize)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      off()
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      eng.dispose()
      engineRef.current = null
      setEngine(null)
      delete document.documentElement.dataset.glassRenderer
    }
  }, [gen])

  const setLevel = useCallback((lvl: 'low' | 'medium' | 'high') => {
    engineRef.current?.setQualityLevel(lvl)
  }, [])

  const setRunning = useCallback((on: boolean) => {
    engineRef.current?.setRunning(on)
  }, [])

  const setSceneTheme = useCallback((theme: SceneTheme) => {
    engineRef.current?.setSceneTheme(theme)
  }, [])

  const setAccents = useCallback((accents: AccentColors) => {
    engineRef.current?.setAccents(accents)
  }, [])

  return (
    <OpticalContext.Provider value={{ engine, supported, level, setLevel, setRunning, setSceneTheme, setAccents }}>
      {children}
      <canvas key={gen} ref={canvasRef} className="glass-engine" aria-hidden="true" />
    </OpticalContext.Provider>
  )
}
