/**
 * GlassDock — the floating navigation dock rendered as a physically
 * convincing glass capsule with real-time refraction, a moving optical lens,
 * chromatic edges, and interactive selection effects.
 *
 * Each dock item is its own glass surface so selection changes produce a
 * distinct optical response.
 */

import { useOptical } from '../graphics/context/OpticalContext'
import { useGlassSurface } from '../graphics/hooks/useGlassSurface'
import { liquidChrome, crystalGlass, clearGlass, type GlassMaterial } from '../graphics/materials/types'
import type { ReactNode } from 'react'

export type DockItem = {
  id: string
  label?: string
  icon: ReactNode
  onClick: () => void
}

export function GlassDock({ items, activeId }: { items: DockItem[]; activeId: string | null }) {
  const { supported } = useOptical()

  return (
    <nav className={`floating-dock ${supported ? 'optical-surface' : 'optical-surface no-webgl-surface'}`} aria-label="Navigation">
      {items.map((item) => {
        const isActive = activeId === item.id
        // Active items get a brighter crystal lens; inactive use liquid chrome.
        const material: GlassMaterial = isActive ? crystalGlass : liquidChrome
        const surfaceId = `dock-${item.id}`
        return (
          <DockButton
            key={item.id}
            id={surfaceId}
            material={material}
            active={isActive}
            label={item.label}
            icon={item.icon}
            onClick={item.onClick}
          />
        )
      })}
    </nav>
  )
}

function DockButton({
  id,
  material,
  active,
  label,
  icon,
  onClick,
}: {
  id: string
  material: GlassMaterial
  active: boolean
  label?: string
  icon: ReactNode
  onClick: () => void
}) {
  const { supported } = useOptical()
  const glassRef = useGlassSurface({ material, id, active })

  const classes = supported
    ? `dock-item ${active ? 'dock-active' : ''}`
    : `dock-item no-webgl-surface ${active ? 'dock-active' : ''}`

  return (
    <button
      ref={glassRef as React.RefObject<HTMLButtonElement>}
      className={classes}
      onClick={onClick}
      style={{ background: 'transparent' }}
      aria-label={label || 'Navigate'}
      aria-current={active ? 'page' : undefined}
    >
      {icon}
      {label && <span>{label}</span>}
    </button>
  )
}

// Re-export for convenience.
export { clearGlass }
