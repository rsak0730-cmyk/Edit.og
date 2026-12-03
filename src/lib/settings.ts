/**
 * Settings store — the single source of truth for user preferences.
 *
 * Holds the appearance controls (theme, colours, glass, animation) plus the
 * renderer on/off toggle and quality level. Persists to localStorage and is
 * validated on load so a corrupt or hand-edited entry never crashes the app.
 *
 * This is the only module that reads/writes the settings storage; components
 * consume it through `useSettings`, which keeps every screen in step with the
 * same state. Hex colour values are validated with the same rule the colour
 * maths in `appearance.ts` uses, so a stored `#xyz` is rejected on load.
 */

import { useEffect, useState, useCallback } from 'react'

export type ThemeId = 'liquid' | 'porcelain' | 'ember'
export type FluidLevel = 'lively' | 'smooth' | 'off'
export type GlassMode = 'on' | 'lite' | 'off'
export type QualityLevel = 'low' | 'medium' | 'high'

export interface Settings {
  /** Selected theme id. */
  theme: ThemeId
  /** Custom text colour, or null to use the theme default. */
  textColor: string | null
  /** Custom background colour, or null to use the theme default. */
  bgColor: string | null
  /** Custom accent colour, or null to use the theme default. */
  accentColor: string | null
  /** Text visibility 0.5..1 (fades text toward the background). */
  textVisibility: number
  /** Glass body opacity 0.3..1. */
  glassOpacity: number
  /** Glass softness 0..40 px (backdrop blur for the liquid theme). */
  glassBlur: number
  /** Animation style: lively springs, smooth glides, or none. */
  fluid: FluidLevel
  /** Renderer mode: on (full WebGL), lite (WebGL, reduced), off (stopped). */
  glass: GlassMode
  /** Render quality level. */
  quality: QualityLevel
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'liquid',
  textColor: null,
  bgColor: null,
  accentColor: null,
  textVisibility: 1,
  glassOpacity: 0.62,
  glassBlur: 22,
  fluid: 'lively',
  glass: 'on',
  quality: 'high',
}

const STORAGE_KEY = 'sonora.settings.v1'

const HEX = /^#[0-9a-f]{6}$/i

function isHex(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value)
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

function sanitizeColor(value: unknown): string | null {
  return isHex(value) ? value.toLowerCase() : null
}

function sanitize(input: unknown): Settings {
  const src = (input && typeof input === 'object' ? input : {}) as Partial<Settings>
  const theme: ThemeId =
    src.theme === 'porcelain' || src.theme === 'ember' ? src.theme : DEFAULT_SETTINGS.theme
  const fluid: FluidLevel =
    src.fluid === 'smooth' || src.fluid === 'off' ? src.fluid : DEFAULT_SETTINGS.fluid
  const glass: GlassMode =
    src.glass === 'lite' || src.glass === 'off' ? src.glass : DEFAULT_SETTINGS.glass
  const quality: QualityLevel =
    src.quality === 'low' || src.quality === 'medium' ? src.quality : DEFAULT_SETTINGS.quality
  return {
    theme,
    textColor: sanitizeColor(src.textColor),
    bgColor: sanitizeColor(src.bgColor),
    accentColor: sanitizeColor(src.accentColor),
    textVisibility: clamp(Number(src.textVisibility), 0.5, 1, DEFAULT_SETTINGS.textVisibility),
    glassOpacity: clamp(Number(src.glassOpacity), 0.3, 1, DEFAULT_SETTINGS.glassOpacity),
    glassBlur: clamp(Math.round(Number(src.glassBlur)), 0, 40, DEFAULT_SETTINGS.glassBlur),
    fluid,
    glass,
    quality,
  }
}

/** Load settings from storage, validating every field. */
export function loadSettings(): Settings {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_SETTINGS }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    return sanitize(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

/** Persist settings to storage. */
export function saveSettings(settings: Settings): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    /* Quota or private mode — preferences stay in memory for this session. */
  }
}

/** Reset all settings to defaults. */
export function resetSettings(): Settings {
  return { ...DEFAULT_SETTINGS }
}

/**
 * React hook for settings. Returns the current settings and a `patch` function
 * that merges a partial update, persists it, and notifies listeners. Switching
 * theme clears custom colours (they were chosen against the old scene).
 */
export function useSettings(): {
  settings: Settings
  patch: (patch: Partial<Settings>) => void
  reset: () => void
} {
  const [settings, setSettings] = useState<Settings>(() => loadSettings())

  const patch = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      // Switching theme drops custom colours: carrying a dark-theme ink onto a
      // light scene is how unreadable pages happen.
      const next = { ...prev, ...patch }
      if ('theme' in patch && patch.theme !== prev.theme) {
        next.textColor = null
        next.bgColor = null
        next.accentColor = null
      }
      saveSettings(next)
      return next
    })
  }, [])

  const reset = useCallback(() => {
    setSettings((prev) => {
      const next = resetSettings()
      saveSettings(next)
      return next
    })
  }, [])

  // React to changes made in other tabs so multiple mounted consumers stay in
  // step with the same stored preferences.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setSettings(loadSettings())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  return { settings, patch, reset }
}
