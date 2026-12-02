/**
 * useGlassSurface — registers a DOM element as a glass surface with the
 * OpticalEngine.
 *
 * Measures the element's viewport rectangle, tracks it through resize and
 * scroll, and captures pointer position for liquid distortion effects. The
 * element's background must be transparent so the engine's rendered glass
 * shows through; text/icons inside render on top naturally.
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
    })
  }, [engine, id, material, active, readRadius])

  useEffect(() => {
    const el = ref.current
    if (!el || !engine || !engine.isSupported) return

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
    })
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

    return () => {
      ro.disconnect()
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', measure)
      el.removeEventListener('pointermove', onPointerMove)
      el.removeEventListener('pointerleave', onPointerLeave)
      engine.unregisterSurface(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, id])

  // Re-measure when active state changes.
  useEffect(() => {
    measure()
  }, [active, measure])

  return ref
}
