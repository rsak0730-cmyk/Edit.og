/**
 * OpticalContext — React context that provides the OpticalEngine instance to
 * glass components, and mounts the engine's WebGL2 canvas.
 *
 * The engine canvas is positioned fixed behind the app content with
 * pointer-events: none, so it renders optical visuals without blocking
 * interaction. If WebGL2 is unavailable, the engine is null and the app falls
 * back to CSS-only optical surfaces (graceful degradation, no crash).
 */

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { detectWebGL2, QualityManager } from '../engine/QualityManager'
import { OpticalEngine } from '../engine/OpticalEngine'

type OpticalContextValue = {
  engine: OpticalEngine | null
  supported: boolean
  level: 'low' | 'medium' | 'high'
  setLevel: (level: 'low' | 'medium' | 'high') => void
}

const OpticalContext = createContext<OpticalContextValue>({
  engine: null,
  supported: false,
  level: 'low',
  setLevel: () => {},
})

export function useOptical(): OpticalContextValue {
  return useContext(OpticalContext)
}

export function OpticalProvider({ children }: { children: ReactNode }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<OpticalEngine | null>(null)
  const [supported, setSupported] = useState(false)
  const [level, setLevelState] = useState<'low' | 'medium' | 'high'>('low')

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
    let engine: OpticalEngine
    try {
      engine = new OpticalEngine(canvas, qm)
    } catch (e) {
      console.warn('[optical] engine init failed, falling back:', e)
      setSupported(false)
      document.documentElement.classList.add('no-webgl')
      return
    }
    engineRef.current = engine
    setSupported(true)
    setLevelState(qm.level)

    engine.onStateChange(({ level: lvl }) => setLevelState(lvl as 'low' | 'medium' | 'high'))
    engine.start()

    const onResize = () => engine.resize()
    const onVisibility = () => engine.handleVisibility()
    window.addEventListener('resize', onResize)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVisibility)
      engine.dispose()
      engineRef.current = null
    }
  }, [])

  const setLevel = (lvl: 'low' | 'medium' | 'high') => {
    engineRef.current?.setQualityLevel(lvl)
  }

  return (
    <OpticalContext.Provider value={{ engine: engineRef.current, supported, level, setLevel }}>
      {children}
      <canvas ref={canvasRef} className="glass-engine" aria-hidden="true" />
    </OpticalContext.Provider>
  )
}
