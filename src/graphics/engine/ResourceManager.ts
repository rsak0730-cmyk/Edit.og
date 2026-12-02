/**
 * ResourceManager — caches compiled shader programs and framebuffer textures,
 * and tracks all GPU resources for cleanup on dispose.
 *
 * Keeps the OpticalEngine free of boilerplate around shader compilation,
 * uniform/attribute location lookup, and ensures no GPU resources leak when
 * the engine is torn down (important for long-running apps and memory hygiene
 * on Android).
 */

type UniformMap = Record<string, WebGLUniformLocation | null>

export class ResourceManager {
  private gl: WebGL2RenderingContext
  private programs = new Map<string, { program: WebGLProgram; uniforms: UniformMap; attribs: Record<string, number> }>()
  private textures = new Set<WebGLTexture>()
  private framebuffers = new Set<WebGLFramebuffer>()

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl
  }

  /** Compile a shader, throwing with the info log on failure. */
  private compileShader(type: number, source: string): WebGLShader {
    const gl = this.gl
    const shader = gl.createShader(type)
    if (!shader) throw new Error('failed to create shader')
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || 'shader compile failed'
      gl.deleteShader(shader)
      throw new Error(`shader compile error: ${log}`)
    }
    return shader
  }

  /** Create (or reuse) a linked program and cache its uniform/attribute locations. */
  getProgram(key: string, vertSrc: string, fragSrc: string): { program: WebGLProgram; uniforms: UniformMap; attribs: Record<string, number> } {
    const cached = this.programs.get(key)
    if (cached) return cached
    const gl = this.gl
    const vert = this.compileShader(gl.VERTEX_SHADER, vertSrc)
    const frag = this.compileShader(gl.FRAGMENT_SHADER, fragSrc)
    const program = gl.createProgram()
    if (!program) throw new Error('failed to create program')
    gl.attachShader(program, vert)
    gl.attachShader(program, frag)
    gl.linkProgram(program)
    gl.deleteShader(vert)
    gl.deleteShader(frag)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) || 'link failed'
      gl.deleteProgram(program)
      throw new Error(`program link error: ${log}`)
    }
    const attribs: Record<string, number> = {}
    const attribCount = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) as number
    for (let i = 0; i < attribCount; i++) {
      const info = gl.getActiveAttrib(program, i)
      if (info) attribs[info.name] = gl.getAttribLocation(program, info.name)
    }
    // Collect active uniforms (names + locations).
    const uniforms: UniformMap = {}
    const uniformCount = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number
    for (let i = 0; i < uniformCount; i++) {
      const info = gl.getActiveUniform(program, i)
      if (info) uniforms[info.name] = gl.getUniformLocation(program, info.name)
    }
    const entry = { program, uniforms, attribs }
    this.programs.set(key, entry)
    return entry
  }

  /** Create a texture and track it for cleanup. */
  createTexture(width: number, height: number, internalFormat: number, format: number, type: number): WebGLTexture {
    const gl = this.gl
    const tex = gl.createTexture()
    if (!tex) throw new Error('failed to create texture')
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    this.textures.add(tex)
    return tex
  }

  /** Create a framebuffer backed by a texture and track it. */
  createFramebuffer(texture: WebGLTexture): WebGLFramebuffer {
    const gl = this.gl
    const fb = gl.createFramebuffer()
    if (!fb) throw new Error('failed to create framebuffer')
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    this.framebuffers.add(fb)
    return fb
  }

  /** Release every tracked GPU resource. Call on engine dispose. */
  dispose(): void {
    const gl = this.gl
    for (const tex of this.textures) gl.deleteTexture(tex)
    for (const fb of this.framebuffers) gl.deleteFramebuffer(fb)
    for (const { program } of this.programs.values()) gl.deleteProgram(program)
    this.textures.clear()
    this.framebuffers.clear()
    this.programs.clear()
  }
}
