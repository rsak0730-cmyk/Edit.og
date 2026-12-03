/**
 * OpticalEngine — the core WebGL2 optical-glass rendering system.
 *
 * Owns a single full-screen WebGL2 canvas and runs a render loop that:
 *   1. Renders an animated background scene to an offscreen framebuffer texture
 *      (the "scene behind the glass"). The scene is theme-aware: a base colour
 *      and a light/dark flag drive whether the board is a tinted wash (light) or
 *      an additive aurora glow (dark), and three accent uniforms carry the
 *      theme's aurora masses.
 *   2. For each registered glass surface, renders the glass shader (refraction,
 *      chromatic dispersion, Fresnel reflections, GPU frost, liquid distortion,
 *      specular highlights) sampling the scene texture, clipped to the surface's
 *      rectangle via the scissor test. In light scenes the glass body lifts to
 *      milk glass so text on a light board stays readable.
 *
 * Glass surfaces register their screen rectangle + material + interaction state.
 * The canvas has pointer-events: none, so HTML elements handle interaction; the
 * engine only renders visuals. HTML glass elements are transparent so the
 * rendered glass shows through, with text/icons on top.
 *
 * Performance & robustness: adaptive resolution, frame-rate caps, quality-gated
 * features, visibility pausing, uniform-location caching, opaque canvas with
 * correct blend funcs, webglcontextlost recovery, plate pruning for elements
 * removed without React cleanup, and full GPU resource cleanup on dispose.
 */

import { QualityManager } from './QualityManager'
import { ResourceManager } from './ResourceManager'
import { Renderer } from './Renderer'
import { backgroundVert, backgroundFrag } from '../shaders/background'
import { glassVert, glassFrag } from '../shaders/glass'
import type { GlassMaterial } from '../materials/types'

/** Aurora accent masses handed to the background + glass shaders. */
export type AccentColors = {
  a: [number, number, number]
  b: [number, number, number]
  c: [number, number, number]
}

/** Theme-driven scene the renderer paints behind the glass. */
export type SceneTheme = {
  /** Base board colour, 0..1 sRGB. */
  base: [number, number, number]
  /** 1 = light scene (tinted wash + milk glass), 0 = dark (additive glow). */
  light: number
}

export type GlassSurfaceState = {
  id: string
  /** Rectangle in CSS pixels (viewport-relative). */
  x: number
  y: number
  w: number
  h: number
  /** Rounded-rect corner radius in CSS px (read from computed border-radius). */
  radius: number
  material: GlassMaterial
  /** Mouse/touch position in surface uv (0..1). */
  mouseX: number
  mouseY: number
  /** Whether the pointer is currently over the surface. */
  mouseActive: boolean
  /** Whether the surface is in an active/selected state. */
  active: boolean
  /** Owning DOM element (for pruning surfaces removed without cleanup). */
  el?: HTMLElement | null
}

type EngineListener = (state: { supported: boolean; level: string }) => void

export class OpticalEngine {
  private canvas: HTMLCanvasElement
  private qm: QualityManager
  private res: ResourceManager
  private renderer: Renderer
  private gl: WebGL2RenderingContext

  private bgProgram: { program: WebGLProgram; uniforms: Record<string, WebGLUniformLocation | null>; attribs: Record<string, number> }
  private glassProgram: { program: WebGLProgram; uniforms: Record<string, WebGLUniformLocation | null>; attribs: Record<string, number> }

  private sceneTexture: WebGLTexture
  private sceneFramebuffer: WebGLFramebuffer
  private sceneWidth = 1
  private sceneHeight = 1

  private surfaces = new Map<string, GlassSurfaceState>()
  private listeners = new Set<EngineListener>()

  private raf = 0
  private running = false
  private startTime = 0
  private lastFrame = 0
  private visible = !document.hidden

  // Theme state — live, updated by useAppearance; not read once at boot.
  private sceneTheme: SceneTheme = { base: [0.1, 0.105, 0.118], light: 0 }
  private accents: AccentColors = {
    a: [0.55, 0.26, 0.18],
    b: [0.42, 0.22, 0.2],
    c: [0.28, 0.12, 0.09],
  }

  private disposed = false
  private contextLost = false

  constructor(canvas: HTMLCanvasElement, qm: QualityManager) {
    this.canvas = canvas
    this.qm = qm
    const gl = qm.context
    if (!gl) throw new Error('OpticalEngine requires a WebGL2 context')
    this.gl = gl
    this.res = new ResourceManager(gl)
    this.renderer = new Renderer(gl)

    // Background program.
    const bg = this.res.getProgram('background', backgroundVert, backgroundFrag)
    this.bgProgram = { program: bg.program, uniforms: bg.uniforms, attribs: bg.attribs }

    // Glass program.
    const glass = this.res.getProgram('glass', glassVert, glassFrag)
    this.glassProgram = { program: glass.program, uniforms: glass.uniforms, attribs: glass.attribs }

    // Scene framebuffer texture (RGBA8, half-res for perf).
    this.sceneTexture = this.res.createTexture(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE)
    this.sceneFramebuffer = this.res.createFramebuffer(this.sceneTexture)

    this.resize()
  }

  /** Whether the engine is actually rendering (WebGL2 available). */
  get isSupported(): boolean {
    return this.qm.isSupported
  }

  get level(): string {
    return this.qm.level
  }

  /** Subscribe to engine state changes. */
  onStateChange(listener: EngineListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    const state = { supported: this.isSupported, level: this.level }
    for (const l of this.listeners) l(state)
  }

  /* --------------------------------------------------------------- theme --- */

  /** Update the theme-driven scene (base colour + light/dark flag). */
  setSceneTheme(theme: SceneTheme): void {
    this.sceneTheme = theme
  }

  /** Update the aurora accent masses used by the background shader. */
  setAccents(accents: AccentColors): void {
    this.accents = accents
  }

  /* ------------------------------------------------------------- surfaces --- */

  /** Register a glass surface. */
  registerSurface(state: GlassSurfaceState): void {
    this.surfaces.set(state.id, state)
  }

  /** Update an existing surface's rectangle + state. */
  updateSurface(id: string, patch: Partial<GlassSurfaceState>): void {
    const existing = this.surfaces.get(id)
    if (!existing) return
    this.surfaces.set(id, { ...existing, ...patch })
  }

  /** Remove a glass surface. */
  unregisterSurface(id: string): void {
    this.surfaces.delete(id)
  }

  /** Adopt surfaces that registered before the engine existed (context recovery). */
  adoptPending(states: GlassSurfaceState[]): void {
    for (const s of states) this.surfaces.set(s.id, s)
  }

  /** Number of currently registered surfaces. */
  get surfaceCount(): number {
    return this.surfaces.size
  }

  /* --------------------------------------------------------------- quality --- */

  /** Set the quality level. */
  setQualityLevel(level: 'low' | 'medium' | 'high'): void {
    this.qm.setLevel(level)
    this.resize()
    this.emit()
  }

  /** Resize the canvas backing store to match the display + quality profile. */
  resize(): void {
    const gl = this.gl
    const dpr = this.qm.dprCap()
    const cssW = window.innerWidth
    const cssH = window.innerHeight
    const w = Math.max(1, Math.floor(cssW * dpr))
    const h = Math.max(1, Math.floor(cssH * dpr))
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
    gl.viewport(0, 0, w, h)

    // Scene texture at a reduced resolution for sampling performance.
    this.sceneWidth = Math.max(1, Math.floor(cssW * dpr * 0.5))
    this.sceneHeight = Math.max(1, Math.floor(cssH * dpr * 0.5))
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTexture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.sceneWidth, this.sceneHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  }

  /* ------------------------------------------------------------- lifecycle --- */

  /** Start the render loop. */
  start(): void {
    if (this.running || !this.qm.isSupported || this.disposed || this.contextLost) {
      this.emit()
      return
    }
    this.running = true
    this.startTime = performance.now()
    this.lastFrame = 0
    this.visible = !document.hidden
    this.loop()
  }

  /** Stop the render loop. Switching back on restarts it (live state). */
  stop(): void {
    this.running = false
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
  }

  /** Live toggle: stop or restart the renderer without disposing. */
  setRunning(on: boolean): void {
    if (on) this.start()
    else this.stop()
  }

  /** Mark the context as lost; stops rendering. Called by the context-lost handler. */
  handleContextLost(): void {
    this.contextLost = true
    this.stop()
  }

  /** Mark the context as restored; the provider rebuilds the engine on a fresh canvas. */
  handleContextRestored(): void {
    this.contextLost = false
  }

  private loop = (): void => {
    if (!this.running) return
    if (!this.visible) {
      this.raf = requestAnimationFrame(this.loop)
      return
    }
    const now = performance.now()
    const fps = this.qm.current.maxFps
    const minFrameMs = 1000 / fps
    if (now - this.lastFrame < minFrameMs) {
      this.raf = requestAnimationFrame(this.loop)
      return
    }
    this.lastFrame = now
    this.render(now - this.startTime)
    this.raf = requestAnimationFrame(this.loop)
  }

  private render(elapsedMs: number): void {
    const gl = this.gl
    const profile = this.qm.current
    const t = elapsedMs / 1000

    // Moving light source positions (shared by background + glass passes).
    const la = [0.5 + 0.2 * Math.sin(t * 0.2), 0.3 + 0.15 * Math.cos(t * 0.17)]
    const lb = [0.4 + 0.2 * Math.cos(t * 0.15), 0.7 + 0.15 * Math.sin(t * 0.19)]

    // Prune surfaces whose owning element left the DOM without React cleanup.
    for (const [id, surf] of this.surfaces) {
      if (surf.el && !surf.el.isConnected) this.surfaces.delete(id)
    }

    const bgU = this.bgProgram.uniforms
    const bgAttribLoc = this.bgProgram.attribs['p'] ?? 0

    // --- Background pass: render scene to framebuffer texture ----------
    // (half-res, for sampling by the glass shader).
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFramebuffer)
    gl.viewport(0, 0, this.sceneWidth, this.sceneHeight)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)

    gl.useProgram(this.bgProgram.program)
    gl.uniform1f(bgU.uTime, t)
    gl.uniform2f(bgU.uRes, this.sceneWidth, this.sceneHeight)
    if (profile.dynamicLighting) {
      gl.uniform2f(bgU.uLightA, la[0], la[1])
      gl.uniform2f(bgU.uLightB, lb[0], lb[1])
    } else {
      gl.uniform2f(bgU.uLightA, 0.5, 0.5)
      gl.uniform2f(bgU.uLightB, 0.5, 0.5)
    }
    // Theme-driven scene.
    gl.uniform3f(bgU.uBase, this.sceneTheme.base[0], this.sceneTheme.base[1], this.sceneTheme.base[2])
    gl.uniform1f(bgU.uLightMode, this.sceneTheme.light)
    gl.uniform3f(bgU.uAccentA, this.accents.a[0], this.accents.a[1], this.accents.a[2])
    gl.uniform3f(bgU.uAccentB, this.accents.b[0], this.accents.b[1], this.accents.b[2])
    gl.uniform3f(bgU.uAccentC, this.accents.c[0], this.accents.c[1], this.accents.c[2])
    this.renderer.bindQuad(this.bgProgram.program, bgAttribLoc)
    this.renderer.drawQuad()

    // --- Base ambience pass: render the scene to the full screen -------
    // (opaque). This gives the animated light-field background everywhere;
    // glass surfaces composite on top with refraction/reflection.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.disable(gl.BLEND)

    gl.useProgram(this.bgProgram.program)
    gl.uniform1f(bgU.uTime, t)
    gl.uniform2f(bgU.uRes, this.canvas.width, this.canvas.height)
    if (profile.dynamicLighting) {
      gl.uniform2f(bgU.uLightA, la[0], la[1])
      gl.uniform2f(bgU.uLightB, lb[0], lb[1])
    } else {
      gl.uniform2f(bgU.uLightA, 0.5, 0.5)
      gl.uniform2f(bgU.uLightB, 0.5, 0.5)
    }
    gl.uniform3f(bgU.uBase, this.sceneTheme.base[0], this.sceneTheme.base[1], this.sceneTheme.base[2])
    gl.uniform1f(bgU.uLightMode, this.sceneTheme.light)
    gl.uniform3f(bgU.uAccentA, this.accents.a[0], this.accents.a[1], this.accents.a[2])
    gl.uniform3f(bgU.uAccentB, this.accents.b[0], this.accents.b[1], this.accents.b[2])
    gl.uniform3f(bgU.uAccentC, this.accents.c[0], this.accents.c[1], this.accents.c[2])
    this.renderer.bindQuad(this.bgProgram.program, bgAttribLoc)
    this.renderer.drawQuad()

    // --- Glass pass: render each surface over the base ambience ---------
    gl.useProgram(this.glassProgram.program)
    const gU = this.glassProgram.uniforms
    const glassAttrib = this.glassProgram.attribs['p'] ?? 0
    this.renderer.bindQuad(this.glassProgram.program, glassAttrib)

    // Opaque canvas + standard alpha blending so the canvas never turns partly
    // transparent under glass. blendFuncSeparate keeps the destination alpha
    // correct (SRC_ALPHA / ONE_MINUS_SRC_ALPHA for colour, ONE / ONE_MINUS_SRC_ALPHA
    // for alpha) so the glass composites cleanly over the opaque base.
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

    // Bind scene texture to unit 0.
    this.renderer.bindTexture(0, this.sceneTexture)
    gl.uniform1i(gU.uScene, 0)
    gl.uniform1f(gU.uTime, t)
    gl.uniform2f(gU.uSceneRes, this.sceneWidth, this.sceneHeight)
    gl.uniform3f(gU.uLightPos, la[0], la[1], 0.5)
    gl.uniform1f(gU.uLightMode, this.sceneTheme.light)

    // Quality feature flags.
    gl.uniform1f(gU.uRefraction, profile.refraction ? 1 : 0)
    gl.uniform1f(gU.uDispersionOn, profile.dispersion ? 1 : 0)
    gl.uniform1f(gU.uReflections, profile.reflections ? 1 : 0)
    gl.uniform1f(gU.uFrost, profile.frost ? 1 : 0)
    gl.uniform1f(gU.uLiquid, profile.liquid ? 1 : 0)

    // DPR scale for converting CSS px rects to device px.
    const dpr = this.qm.dprCap()

    let count = 0
    for (const surf of this.surfaces.values()) {
      if (count >= profile.maxGlassSurfaces) break
      if (surf.w <= 0 || surf.h <= 0) continue

      // Convert CSS px rect to device px.
      const dx = surf.x * dpr
      const dy = surf.y * dpr
      const dw = surf.w * dpr
      const dh = surf.h * dpr

      this.renderer.setScissor(Math.floor(dx), Math.floor(dy), Math.ceil(dw), Math.ceil(dh))

      // Corner radius in uv fraction (of the shorter side).
      const minSide = Math.min(surf.w, surf.h)
      const radiusFrac = minSide > 0 ? Math.min(0.5, surf.radius / minSide) : 0

      gl.uniform2f(gU.uRes, surf.w, surf.h)
      gl.uniform1f(gU.uRadius, radiusFrac)
      gl.uniform2f(gU.uMouse, surf.mouseX, surf.mouseY)
      gl.uniform1f(gU.uMouseActive, surf.mouseActive ? 1 : 0)

      const m = surf.material
      gl.uniform1f(gU.uIor, m.ior)
      gl.uniform1f(gU.uThickness, m.thickness)
      gl.uniform1f(gU.uCurvature, m.curvature)
      gl.uniform1f(gU.uDispersion, m.dispersion)
      gl.uniform1f(gU.uRoughness, m.roughness)
      gl.uniform3f(gU.uTint, m.tint[0], m.tint[1], m.tint[2])
      gl.uniform1f(gU.uTintAlpha, m.tintAlpha)
      gl.uniform1f(gU.uSpecular, m.specular)
      gl.uniform1f(gU.uFresnelPower, m.fresnelPower)

      this.renderer.drawQuad()
      count++
    }
    this.renderer.disableScissor()
    gl.disable(gl.BLEND)
  }

  /** Handle page visibility changes. */
  handleVisibility(): void {
    this.visible = !document.hidden
    if (this.visible) {
      this.startTime = performance.now()
      this.lastFrame = 0
    }
  }

  /** Full teardown: stop loop, remove listeners, release all GPU resources. */
  dispose(): void {
    this.disposed = true
    this.stop()
    this.listeners.clear()
    this.surfaces.clear()
    if (!this.contextLost) {
      this.res.dispose()
      this.renderer.dispose()
    }
  }
}
