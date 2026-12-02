/**
 * Glass material definitions.
 *
 * Each material is a reusable configuration of optical parameters consumed by
 * the glass shader. Materials are plain data — the OpticalEngine reads them
 * and uploads the values as uniforms.
 */

export type GlassMaterial = {
  /** Display name. */
  name: string
  /** Refractive index (1.0 = no refraction, ~1.5 = glass). */
  ior: number
  /** Glass thickness factor (affects edge distortion). */
  thickness: number
  /** Surface curvature / lens strength. */
  curvature: number
  /** Chromatic dispersion intensity (0 = none, ~0.3 = strong). */
  dispersion: number
  /** Frost roughness (0 = clear, 1 = heavy frost). */
  roughness: number
  /** Material tint colour (RGB 0..1). */
  tint: [number, number, number]
  /** Material tint opacity (0..1). */
  tintAlpha: number
  /** Specular highlight strength. */
  specular: number
  /** Fresnel edge falloff power. */
  fresnelPower: number
}

/** Clear optical glass — high transmission, subtle dispersion, sharp specular. */
export const clearGlass: GlassMaterial = {
  name: 'Clear Optical Glass',
  ior: 1.45,
  thickness: 0.5,
  curvature: 0.10,
  dispersion: 0.08,
  roughness: 0.0,
  tint: [0.92, 0.94, 1.0],
  tintAlpha: 0.06,
  specular: 1.2,
  fresnelPower: 2.5,
}

/** Smoked glass — darkened tint, reduced transmission, softer reflections. */
export const smokedGlass: GlassMaterial = {
  name: 'Smoked Glass',
  ior: 1.42,
  thickness: 0.7,
  curvature: 0.08,
  dispersion: 0.06,
  roughness: 0.12,
  tint: [0.12, 0.13, 0.18],
  tintAlpha: 0.55,
  specular: 0.8,
  fresnelPower: 2.2,
}

/** Crystal glass — strong dispersion, bright specular, high curvature lens. */
export const crystalGlass: GlassMaterial = {
  name: 'Crystal Glass',
  ior: 1.55,
  thickness: 0.6,
  curvature: 0.18,
  dispersion: 0.22,
  roughness: 0.0,
  tint: [0.95, 0.96, 1.0],
  tintAlpha: 0.04,
  specular: 1.6,
  fresnelPower: 3.0,
}

/** Liquid chrome — mirror-like, heavy reflections, fluid distortion. */
export const liquidChrome: GlassMaterial = {
  name: 'Liquid Chrome',
  ior: 1.30,
  thickness: 0.4,
  curvature: 0.14,
  dispersion: 0.10,
  roughness: 0.05,
  tint: [0.80, 0.82, 0.88],
  tintAlpha: 0.20,
  specular: 2.0,
  fresnelPower: 1.8,
}

/** Holographic glass — iridescent tint, strong dispersion, spectral fringes. */
export const holographicGlass: GlassMaterial = {
  name: 'Holographic Glass',
  ior: 1.48,
  thickness: 0.5,
  curvature: 0.12,
  dispersion: 0.30,
  roughness: 0.02,
  tint: [0.65, 0.75, 0.95],
  tintAlpha: 0.12,
  specular: 1.4,
  fresnelPower: 2.8,
}

/** Frosted crystal — clear core with frosted diffusion and imperfections. */
export const frostedCrystal: GlassMaterial = {
  name: 'Frosted Crystal',
  ior: 1.46,
  thickness: 0.6,
  curvature: 0.12,
  dispersion: 0.10,
  roughness: 0.55,
  tint: [0.88, 0.90, 0.96],
  tintAlpha: 0.10,
  specular: 1.0,
  fresnelPower: 2.5,
}

/** All materials indexed by key for convenient lookup. */
export const materials = {
  clear: clearGlass,
  smoked: smokedGlass,
  crystal: crystalGlass,
  chrome: liquidChrome,
  holographic: holographicGlass,
  frosted: frostedCrystal,
} as const

export type MaterialKey = keyof typeof materials
