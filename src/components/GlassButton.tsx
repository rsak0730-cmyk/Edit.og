/**
 * GlassButton — a button rendered as an optical glass surface with an
 * interactive selection state. Uses the OpticalEngine for refraction/
 * dispersion/reflections; falls back to CSS optical styling when WebGL2 is
 * unavailable.
 */

import { forwardRef, useId, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { useOptical } from '../graphics/context/OpticalContext'
import { useGlassSurface } from '../graphics/hooks/useGlassSurface'
import { clearGlass, crystalGlass, type GlassMaterial } from '../graphics/materials/types'

type GlassButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  material?: GlassMaterial
  /** Surface id for the optical engine. Auto-generated when omitted. */
  id?: string
  active?: boolean
  children: ReactNode
}

export const GlassButton = forwardRef<HTMLButtonElement, GlassButtonProps>(function GlassButton(
  { material = clearGlass, id, active = false, className = '', children, style, ...rest },
  _ref,
) {
  const { supported } = useOptical()
  const autoId = useId()
  const surfaceId = id ?? `glass-btn-${autoId}`
  // Selection state uses crystal glass for a brighter optical response.
  const mat = active ? crystalGlass : material
  const glassRef = useGlassSurface({ material: mat, id: surfaceId, active })

  const classes = supported
    ? `glass-button ${active ? 'glass-button-active' : ''} ${className}`
    : `glass-button no-webgl-surface ${active ? 'glass-button-active' : ''} ${className}`

  return (
    <button
      ref={glassRef as React.Ref<HTMLButtonElement>}
      className={classes}
      style={{ background: 'transparent', ...style }}
      {...rest}
    >
      {children}
    </button>
  )
})
