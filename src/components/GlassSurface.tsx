/**
 * GlassSurface — wraps a child element and registers it with the OpticalEngine
 * as a rendered glass surface. The element's background is transparent so the
 * engine's optical rendering (refraction, dispersion, reflections, frost,
 * liquid) shows through, while child content (text, icons) renders on top.
 *
 * Falls back gracefully: if WebGL2 is unavailable, the element still gets the
 * CSS optical-surface treatment (no crash).
 */

import { forwardRef, type ReactNode } from 'react'
import { useOptical } from '../graphics/context/OpticalContext'
import { useGlassSurface } from '../graphics/hooks/useGlassSurface'
import type { GlassMaterial } from '../graphics/materials/types'

type GlassSurfaceProps = {
  material: GlassMaterial
  id: string
  active?: boolean
  className?: string
  children: ReactNode
  /** Optional style override. */
  style?: React.CSSProperties
}

export const GlassSurface = forwardRef<HTMLElement, GlassSurfaceProps>(function GlassSurface(
  { material, id, active = false, className = '', children, style },
  _ref,
) {
  const { supported } = useOptical()
  const glassRef = useGlassSurface({ material, id, active })

  // When WebGL2 is unavailable, use the CSS optical-surface fallback styling.
  const classes = supported ? `optical-surface ${className}` : `optical-surface no-webgl-surface ${className}`

  return (
    <div
      ref={glassRef as React.RefObject<HTMLDivElement>}
      className={classes}
      style={{ background: 'transparent', ...style }}
    >
      {children}
    </div>
  )
})
