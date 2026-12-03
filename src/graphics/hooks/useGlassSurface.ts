/**
 * useGlassSurface — registers a DOM element as a glass surface with the
 * OpticalEngine.
 *
 * Measures the element's viewport rectangle, tracks it through resize and
 * scroll, and captures pointer position for liquid distortion effects. The
 * element's background must be transparent so the engine's rendered glass
 * shows through; text/icons inside render on top naturally.
 *
 * Registration uses a stable callback ref: the engine registration happens once
 * when the element mounts (and again only if the engine instance changes, e.g.
 * after a context-loss rebuild), never on every render. The owning element is
 * passed to the engine so it can prune surfaces removed without React cleanup.
 * If the engine is not yet available at mount, the surface is adopted as soon
 * as the engine starts.
 *
 * Returns a ref to attach to the target element and a `active` setter for
 * selection states.
 */

import { useCallback, useEffect, useRef } from 'react'
import { useOptical } from '../context/OpticalContext'
import type { GlassMaterial } from '../materials/types'

export type UseGlassSurfaceOptions = {
  /** Material key/definition. */
  material: GlassMaterial
  /** Unique id for the surface. */
  id: string
  /** Whether the surface is currently active/selected. */
  active?: boolean
}

export function useGlassSurface({ material, id, active = false }: UseGlassSurfaceOptions) {
  const { engine } = useOptical()
  const ref = useRef<HTMLElement | null>(null)
  const mouseRef = useRef({ x: 0.5, y: 0.5, active: false })
  // Track the engine we registered against so we can re-register on rebuild
  // without re-registering on every render.
  const registeredEngine = useRef<unknown>(null)

  const readRadius = useCallback((): number => {
    const el = ref.current
    if (!el) return 0
    const style = window.getComputedStyle(el)
    const br = style.borderRadius || '0px'
    // border-radius can be "12px" or "12px 12px 12px 12px" — take the first.
    const first = br.split(',')[0].trim().split(/\s+/)[0]
    const px = parseFloat(first)
    return Number.isFinite(px) ? px : 0
  }, [])

  const measure = useCallback(() => {
    const el = ref.current
    if (!el || !engine) return
    const rect = el.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    engine.updateSurface(id, {
      x: rect.left,
      y: rect.top,
      w: rect.width,
      h: rect.height,
      radius: readRadius(),
      material,
      mouseX: mouseRef.current.x,
      mouseY: mouseRef.current.y,
      mouseActive: mouseRef.current.active,
      active,
      el,
    })
  }, [engine, id, material, active, readRadius])

  // Stable callback ref: register/measure on mount and when the engine instance
  // changes; never re-register on every render.
  const setRef = useCallback(
    (el: HTMLElement | null) => {
      ref.current = el
      if (!el || !engine || !engine.isSupported) return
      if (registeredEngine.current !== engine) {
        engine.registerSurface({
          id,
          x: 0,
          y: 0,
          w: 0,
          h: 0,
          radius: readRadius(),
          material,
          mouseX: 0.5,
          mouseY: 0.5,
          mouseActive: false,
          active,
          el,
        })
        registeredEngine.current = engine
      }
      measure()

      // Track size changes.
      const ro = new ResizeObserver(() => measure())
      ro.observe(el)

      // Track position changes from scroll/layout.
      const onScroll = () => measure()
      window.addEventListener('scroll', onScroll, { passive: true })
      window.addEventListener('resize', measure)

      // Pointer tracking for liquid effects.
      const onPointerMove = (e: PointerEvent) => {
        const rect = el.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) return
        mouseRef.current = {
          x: (e.clientX - rect.left) / rect.width,
          y: (e.clientY - rect.top) / rect.height,
          active: true,
        }
        engine.updateSurface(id, { mouseX: mouseRef.current.x, mouseY: mouseRef.current.y, mouseActive: true })
      }
      const onPointerLeave = () => {
        mouseRef.current.active = false
        engine.updateSurface(id, { mouseActive: false })
      }
      el.addEventListener('pointermove', onPointerMove)
      el.addEventListener('pointerleave', onPointerLeave)

      // Stash cleanup on the element so the next callback ref invocation and
      // the unmount path both run it.
      const cleanup = () => {
        ro.disconnect()
        window.removeEventListener('scroll', onScroll)
        window.removeEventListener('resize', measure)
        el.removeEventListener('pointermove', onPointerMove)
        el.removeEventListener('pointerleave', onPointerLeave)
        if (registeredEngine.current === engine) {
          engine.unregisterSurface(id)
          registeredEngine.current = null
        }
      }
      ;(el as HTMLElement & { __glassCleanup?: () => void }).__glassCleanup = cleanup
    },
    [engine, id, material, active, measure, readRadius],
  )

  useEffect(() => {
    return () => {
      const el = ref.current
      const cleanup = (el as HTMLElement & { __glassCleanup?: () => void } | null)?.__glassCleanup
      cleanup?.()
      ref.current = null
      if (engine && registeredEngine.current === engine) {
        engine.unregisterSurface(id)
        registeredEngine.current = null
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, id])

  // Re-measure when active state changes.
  useEffect(() => {
    measure()
  }, [active, measure])

  return setRef
}
