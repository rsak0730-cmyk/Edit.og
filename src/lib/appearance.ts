/**
 * Appearance: themes plus the user's own colour and visibility controls.
 *
 * Three themes ship, each a complete skin driven by CSS custom properties
 * (`src/styles/themes.css`). This module owns the part CSS cannot do:
 *
 *   - turning the user's picks (text colour, background colour, accent, text
 *     visibility, glass strength) into derived tokens that stay readable;
 *   - handing the WebGL renderer the matching scene colour, so the canvas behind
 *     the UI is never a dark aurora under dark ink;
 *   - measuring contrast, so the settings screen can say when a combination fails.
 *
 * Everything here is pure (no runtime imports — the engine/settings imports are
 * type-only and erased at compile time), which is why the colour maths is unit
 * tested directly. `useAppearance`, which wires the resolved appearance onto the
 * OpticalEngine and the document root, lives in `useAppearance.ts`.
 *
 * `applyAppearance` is the single place that writes the `data-theme`,
 * `data-fluid`, `data-scene` and `data-glass` attributes on <html>.
 */

import type { Settings, ThemeId, FluidLevel } from './settings'
import type { AccentColors } from '../graphics/engine/OpticalEngine'

export type { ThemeId, FluidLevel }

export interface ThemeDef {
  id: ThemeId
  label: string
  blurb: string
  /** Light scenes get a tinted wash; dark scenes get an additive glow. */
  light: boolean
  /** Scene colour handed to the renderer (0..1 sRGB). */
  base: [number, number, number]
  /** Default aurora masses for the renderer, before artwork colour is mixed in. */
  accents: AccentColors
  /** Default colours the controls fall back to (also used for the swatches). */
  defaults: { text: string; bg: string; accent: string }
  swatch: [string, string, string]
}

export const THEMES: Record<ThemeId, ThemeDef> = {
  liquid: {
    id: 'liquid',
    label: 'Liquid Glass',
    blurb: 'Clear, refractive glass over a pale iridescent sky.',
    light: true,
    base: [0.9, 0.94, 0.98],
    accents: {
      a: [0.98, 0.7, 0.58],
      b: [0.62, 0.6, 0.98],
      c: [0.52, 0.88, 0.9],
    },
    defaults: { text: '#0f1b2d', bg: '#e6eff9', accent: '#3b82f6' },
    swatch: ['#f9b08f', '#9d98fa', '#85e0e6'],
  },
  porcelain: {
    id: 'porcelain',
    label: 'Mint Porcelain',
    blurb: 'Soft pressed ceramic. Calm, matte, tactile.',
    light: false,
    base: [0.035, 0.035, 0.06],
    accents: {
      a: [0.64, 0.55, 0.95],
      b: [0.27, 0.74, 0.83],
      c: [0.4, 0.36, 0.7],
    },
    defaults: { text: '#f4f2fb', bg: '#09090f', accent: '#a78bfa' },
    swatch: ['#3a3158', '#a78bfa', '#70d9e9'],
  },
  ember: {
    id: 'ember',
    label: 'Ember Clay',
    blurb: 'Dark gunmetal with rose-gold edges and a hot core.',
    light: false,
    base: [0.1, 0.105, 0.118],
    accents: {
      a: [0.55, 0.26, 0.18],
      b: [0.42, 0.22, 0.2],
      c: [0.28, 0.12, 0.09],
    },
    defaults: { text: '#f1e6e1', bg: '#1b1c20', accent: '#e8997f' },
    swatch: ['#3a3b41', '#e8997f', '#b8553d'],
  },
}

export const THEME_ORDER: ThemeId[] = ['liquid', 'porcelain', 'ember']

/* ------------------------------------------------------------- colour maths */

export type RGB = [number, number, number]

const HEX = /^#[0-9a-f]{6}$/i

export const isHex = (value: unknown): value is string => typeof value === 'string' && HEX.test(value)

export function hexToRgb(hex: string): RGB {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgbToHex([r, g, b]: RGB): string {
  const part = (v: number): string => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`
}

/** Linear blend of two hex colours; t = 0 gives `a`, t = 1 gives `b`. */
export function mixHex(a: string, b: string, t: number): string {
  const x = hexToRgb(a)
  const y = hexToRgb(b)
  const k = Math.min(1, Math.max(0, t))
  return rgbToHex([x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k])
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const lin = (v: number): number => {
    const n = v / 255
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
  }
  const [r, g, b] = hexToRgb(hex)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** WCAG contrast ratio, 1..21. */
export function contrast(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** Black-ish or white-ish ink, whichever reads better on `bg`. */
export function readableOn(bg: string): string {
  return contrast('#0f1b2d', bg) >= contrast('#f6f2ee', bg) ? '#0f1b2d' : '#f6f2ee'
}

/* ------------------------------------------------------------- derivation */

export interface Resolved {
  theme: ThemeDef
  text: string
  bg: string
  accent: string
  /** Secondary and tertiary text tones after the visibility control. */
  ink: { 1: string; 2: string; 3: string; 4: string }
  /** Contrast of the faintest *text* tone (ink-3) against the background. */
  hintContrast: number
  bodyContrast: number
  custom: boolean
}

export type AppearanceInput = Pick<
  Settings,
  'theme' | 'textColor' | 'bgColor' | 'accentColor' | 'textVisibility' | 'glassOpacity' | 'glassBlur' | 'fluid' | 'glass'
>

export function resolveAppearance(input: AppearanceInput): Resolved {
  const theme = THEMES[input.theme] ?? THEMES.liquid
  const bg = isHex(input.bgColor) ? input.bgColor : theme.defaults.bg
  // With a custom background and no custom text, pick the ink that reads on it
  // rather than leaving the theme's ink on a colour it was never tested against.
  const text = isHex(input.textColor)
    ? input.textColor
    : isHex(input.bgColor)
      ? readableOn(input.bgColor)
      : theme.defaults.text
  const accent = isHex(input.accentColor) ? input.accentColor : theme.defaults.accent

  // Visibility fades text toward the board. 1 = full strength.
  const v = Math.min(1, Math.max(0.5, input.textVisibility))
  const base = mixHex(text, bg, (1 - v) * 0.7)
  const ink = {
    1: base,
    2: mixHex(base, bg, 0.14),
    3: mixHex(base, bg, 0.26),
    4: mixHex(base, bg, 0.5),
  }
  return {
    theme,
    text,
    bg,
    accent,
    ink,
    hintContrast: contrast(ink[3], bg),
    bodyContrast: contrast(ink[1], bg),
    custom: isHex(input.bgColor) || isHex(input.textColor) || isHex(input.accentColor),
  }
}

/**
 * Mixes the artwork's colours into the theme's aurora. Light themes take only a
 * share of the artwork so a saturated cover cannot wash the page behind ink.
 */
export function blendAccents(theme: ThemeDef, art: AccentColors | null): AccentColors {
  if (!art) return theme.accents
  const k = theme.light ? 0.38 : 0.6
  const m = (x: RGB, y: RGB): RGB => [x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k]
  return { a: m(theme.accents.a, art.a), b: m(theme.accents.b, art.b), c: m(theme.accents.c, art.c) }
}

/** The scene colour the renderer should use: the user's background when set. */
export function sceneBase(resolved: Resolved): RGB {
  if (resolved.custom && resolved.bg !== resolved.theme.defaults.bg) {
    const [r, g, b] = hexToRgb(resolved.bg)
    return [r / 255, g / 255, b / 255]
  }
  return resolved.theme.base
}

/** Everything that becomes an inline custom property on <html>. */
export function appearanceVars(resolved: Resolved, input: AppearanceInput): Record<string, string> {
  const { theme, bg, accent, ink } = resolved
  const hasBg = isHex(input.bgColor)
  const vars: Record<string, string> = {
    '--ink-1': ink[1],
    '--ink-2': ink[2],
    '--ink-3': ink[3],
    '--ink-4': ink[4],
    '--text-1': ink[1],
    '--text-2': ink[2],
    '--text-3': ink[3],
    '--accent': accent,
    '--accent-strong': mixHex(accent, theme.light ? '#000000' : '#ffffff', 0.18),
    '--accent-ink': readableOn(accent),
    '--accent-glow': `${accent}3d`,
    '--glass-strength': String(input.glassOpacity),
    '--glass-blur-px': `${input.glassBlur}px`,
  }
  if (hasBg) {
    const surface = (t: number): string => mixHex(bg, '#ffffff', t)
    const deep = mixHex(bg, '#000000', 0.04)
    vars['--board-0'] = deep
    vars['--board-1'] = bg
    vars['--board-2'] = surface(0.16)
    vars['--stage-0'] = deep
    vars['--stage-1'] = bg
    if (theme.id === 'porcelain') {
      vars['--porcelain-0'] = surface(0.1)
      vars['--porcelain-1'] = bg
      vars['--porcelain-2'] = mixHex(bg, '#000000', 0.05)
      vars['--porcelain-3'] = mixHex(bg, '#000000', 0.12)
    }
    vars['--user-bg'] = bg
  }
  return vars
}

const MANAGED = [
  '--ink-1', '--ink-2', '--ink-3', '--ink-4', '--text-1', '--text-2', '--text-3',
  '--accent', '--accent-strong', '--accent-ink', '--accent-glow',
  '--glass-strength', '--glass-blur-px',
  '--board-0', '--board-1', '--board-2', '--stage-0', '--stage-1',
  '--porcelain-0', '--porcelain-1', '--porcelain-2', '--porcelain-3', '--user-bg',
]

/**
 * Writes the appearance onto <html>. This is the single place that sets the
 * `data-theme`, `data-fluid`, `data-scene` and `data-glass` attributes and the
 * inline custom properties, so no other module touches them. Exported so tests
 * can run it without React.
 */
export function applyAppearance(root: HTMLElement, input: AppearanceInput): Resolved {
  const resolved = resolveAppearance(input)
  root.dataset.theme = input.theme
  root.dataset.fluid = input.fluid
  root.dataset.scene = resolved.theme.light ? 'light' : 'dark'
  root.dataset.glass = input.glass
  for (const name of MANAGED) root.style.removeProperty(name)
  for (const [name, value] of Object.entries(appearanceVars(resolved, input))) {
    root.style.setProperty(name, value)
  }
  // The browser UI follows the scene so the status bar never clashes.
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) meta.content = isHex(input.bgColor) ? input.bgColor : resolved.theme.defaults.bg
  root.style.colorScheme = resolved.theme.light ? 'light' : 'dark'
  return resolved
}
