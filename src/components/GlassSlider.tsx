/**
 * GlassSlider — an optical glass slider for the player's progress and volume
 * controls. The glass surface refracts the background; the thumb is a
 * reflective glass knob. Built on the native range input for accessibility,
 * styled to sit on top of the optical glass surface.
 */

import { useOptical } from '../graphics/context/OpticalContext'
import { useGlassSurface } from '../graphics/hooks/useGlassSurface'
import { clearGlass, liquidChrome, type GlassMaterial } from '../graphics/materials/types'
import type { InputHTMLAttributes } from 'react'

type GlassSliderProps = InputHTMLAttributes<HTMLInputElement> & {
  id: string
  material?: GlassMaterial
  active?: boolean
}

export function GlassSlider({ id, material = clearGlass, active = false, className = '', style, ...rest }: GlassSliderProps) {
  const { supported } = useOptical()
  const glassRef = useGlassSurface({ material: active ? liquidChrome : material, id, active })

  // The glass surface is a wrapper; the range input sits inside.
  return (
    <div
      ref={glassRef as React.RefObject<HTMLDivElement>}
      className={supported ? `glass-slider optical-surface ${className}` : `glass-slider optical-surface no-webgl-surface ${className}`}
      style={{ background: 'transparent', padding: '6px 0', ...style }}
    >
      <input
        type="range"
        className="glass-slider-input"
        {...rest}
        style={{ width: '100%', ...(style || {}) }}
      />
    </div>
  )
}
