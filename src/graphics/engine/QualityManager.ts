/**
 * QualityManager — device-based quality profiles, adaptive render resolution,
 * and frame-rate management for the optical glass engine.
 *
 * Three quality levels:
 *   LOW   — simplified shaders, minimal effects, low resolution/fps.
 *   MEDIUM — refraction, reflections, limited dispersion.
 *   HIGH  — full optical effects, dynamic lighting, advanced dispersion.
 *
 * Detects WebGL2 capability, device class (mobile vs desktop, GPU tier), and
 * respects prefers-reduced-motion. Provides a graceful fallback when WebGL2 is
 * unavailable so the application never crashes.
 */

export type QualityLevel = 'low' | 'medium' | 'high'

export type QualityProfile = {
  level: QualityLevel
  /** Backing-store scale relative to CSS pixels (1.0 = full). */
  resolutionScale: number
  /** Maximum frames rendered per second. */
  maxFps: number
  /** Enable screen-space refraction. */
  refraction: boolean
  /** Enable chromatic dispersion. */
  dispersion: boolean
  /** Enable Fresnel reflections + specular highlights. */
  reflections: boolean
  /** Enable GPU frosted-glass diffusion. */
  frost: boolean
  /** Enable liquid distortion (mouse/touch response). */
  liquid: boolean
  /** Enable moving light sources in the background scene. */
  dynamicLighting: boolean
  /** Maximum number of glass surfaces rendered with full effects. */
  maxGlassSurfaces: number
}

const PROFILES: Record<QualityLevel, QualityProfile> = {
  low: {
    level: 'low',
    resolutionScale: 0.5,
    maxFps: 20,
    refraction: false,
    dispersion: false,
    reflections: false,
    frost: false,
    liquid: false,
    dynamicLighting: true,
    maxGlassSurfaces: 4,
  },
  medium: {
    level: 'medium',
    resolutionScale: 0.75,
    maxFps: 30,
    refraction: true,
    dispersion: true,
    reflections: true,
    frost: false,
    liquid: false,
    dynamicLighting: true,
    maxGlassSurfaces: 6,
  },
  high: {
    level: 'high',
    resolutionScale: 1.0,
    maxFps: 60,
    refraction: true,
    dispersion: true,
    reflections: true,
    frost: true,
    liquid: true,
    dynamicLighting: true,
    maxGlassSurfaces: 24,
  },
}

/** Result of WebGL2 capability detection. */
export type WebGLCapability = {
  supported: boolean
  context: WebGL2RenderingContext | null
  reason?: string
}

/** Detect WebGL2 support and obtain a context. */
export function detectWebGL2(canvas?: HTMLCanvasElement): WebGLCapability {
  try {
    const c = canvas || document.createElement('canvas')
    // Opaque canvas: the engine paints a full opaque base ambience every frame,
    // so the drawing buffer never needs an alpha channel. This keeps the canvas
    // from turning partly transparent under glass.
    const gl = c.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    }) as WebGL2RenderingContext | null
    if (!gl) {
      return { supported: false, context: null, reason: 'webgl2 context unavailable' }
    }
    // Verify a minimal shader compiles (some devices report webgl2 but fail).
    const test = gl.createShader(gl.FRAGMENT_SHADER)
    if (!test) {
      return { supported: false, context: null, reason: 'shader creation failed' }
    }
    gl.shaderSource(test, '#version 300 es\nprecision mediump float;void main(){}')
    gl.compileShader(test)
    if (!gl.getShaderParameter(test, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(test) || 'shader compile failed'
      gl.deleteShader(test)
      return { supported: false, context: null, reason: log }
    }
    gl.deleteShader(test)
    return { supported: true, context: gl }
  } catch (e) {
    return { supported: false, context: null, reason: e instanceof Error ? e.message : 'exception' }
  }
}

/** Heuristic device classification. */
export type DeviceClass = 'mobile-low' | 'mobile' | 'desktop'

function classifyDevice(): DeviceClass {
  const ua = navigator.userAgent || ''
  const isMobile = /Android|iPhone|iPad|iPod|Mobile|Silk/i.test(ua)
  const cores = (navigator.hardwareConcurrency || 2)
  const memory = (navigator as any).deviceMemory || 4
  if (isMobile && (cores <= 4 || memory <= 3)) return 'mobile-low'
  if (isMobile) return 'mobile'
  return 'desktop'
}

/** Determine the recommended quality level for the current device. */
export function detectQualityLevel(capability: WebGLCapability): QualityLevel {
  if (!capability.supported) return 'low'
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced) return 'low'
  const device = classifyDevice()
  // Low-end mobile: cap at medium; everything else can run high.
  if (device === 'mobile-low') return 'medium'
  return 'high'
}

export class QualityManager {
  private profile: QualityProfile
  private capability: WebGLCapability
  readonly deviceClass: DeviceClass

  constructor(capability: WebGLCapability) {
    this.capability = capability
    this.deviceClass = classifyDevice()
    const level = detectQualityLevel(capability)
    this.profile = { ...PROFILES[level] }
  }

  get isSupported(): boolean {
    return this.capability.supported
  }

  get context(): WebGL2RenderingContext | null {
    return this.capability.context
  }

  get current(): QualityProfile {
    return this.profile
  }

  get level(): QualityLevel {
    return this.profile.level
  }

  /** Manually set the quality level (clamped to device capability). */
  setLevel(level: QualityLevel): void {
    if (!this.capability.supported && level !== 'low') {
      this.profile = { ...PROFILES.low }
      return
    }
    this.profile = { ...PROFILES[level] }
  }

  /** Effective DPR cap for the backing store (accounts for resolution scale). */
  dprCap(): number {
    const base = this.deviceClass === 'mobile' || this.deviceClass === 'mobile-low' ? 1 : 1.5
    return Math.min(window.devicePixelRatio || 1, base) * this.profile.resolutionScale
  }
}
