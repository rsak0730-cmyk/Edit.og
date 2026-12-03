/**
 * useAppearance — the React wiring for the appearance system.
 *
 * Kept separate from `appearance.ts` (which is pure and unit tested) so the
 * colour maths can be tested without loading the engine or React. This hook
 * applies the resolved appearance to <html> and pushes the scene colour +
 * accents to the OpticalEngine so the canvas never shows a dark aurora under a
 * light theme.
 *
 * The attribute write happens during render (deferring `data-theme` to an
 * effect would paint one frame of the previous theme on every switch); the
 * full variable set and the engine state are applied in effects.
 */

import { useEffect } from 'react'
import { useOptical } from '../graphics/context/OpticalContext'
import type { AccentColors } from '../graphics/engine/OpticalEngine'
import {
  applyAppearance,
  blendAccents,
  resolveAppearance,
  sceneBase,
  type AppearanceInput,
  type Resolved,
} from './appearance'

export function useAppearance(input: AppearanceInput, art: AccentColors | null): Resolved {
  const { engine } = useOptical()
  const resolved = resolveAppearance(input)

  // Render-phase on purpose: an effect would paint one frame of the previous
  // theme on every switch. The full variable set is applied in the effect below.
  if (typeof document !== 'undefined' && document.documentElement.dataset.theme !== input.theme) {
    document.documentElement.dataset.theme = input.theme
    document.documentElement.dataset.scene = resolved.theme.light ? 'light' : 'dark'
    document.documentElement.dataset.glass = input.glass
  }

  useEffect(() => {
    applyAppearance(document.documentElement, input)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    input.theme, input.textColor, input.bgColor, input.accentColor,
    input.textVisibility, input.glassOpacity, input.glassBlur, input.fluid, input.glass,
  ])

  const base = sceneBase(resolved)
  const baseKey = base.join(',')
  useEffect(() => {
    engine?.setSceneTheme({ base, light: resolved.theme.light ? 1 : 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseKey, resolved.theme.light, engine])

  const accents = blendAccents(resolved.theme, art)
  const accentKey = `${resolved.theme.id}|${accents.a}|${accents.b}|${accents.c}`
  useEffect(() => {
    engine?.setAccents(accents)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accentKey, engine])

  return resolved
}
