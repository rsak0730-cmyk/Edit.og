/**
 * Renderer — thin WebGL2 drawing helpers used by the OpticalEngine.
 *
 * Owns the fullscreen-quad geometry and exposes small primitives for drawing
 * the background pass and per-surface glass passes. Keeps the engine code
 * focused on orchestration rather than raw GL calls.
 */

export class Renderer {
  readonly gl: WebGL2RenderingContext
  private quadBuffer: WebGLBuffer

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl
    const quad = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1])
    const buf = gl.createBuffer()
    if (!buf) throw new Error('failed to create quad buffer')
    this.quadBuffer = buf
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW)
  }

  /** Bind the fullscreen quad and set up the vertex attribute. */
  bindQuad(program: WebGLProgram, attribLoc: number): void {
    const gl = this.gl
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer)
    gl.enableVertexAttribArray(attribLoc)
    gl.vertexAttribPointer(attribLoc, 2, gl.FLOAT, false, 0, 0)
  }

  /** Draw the fullscreen quad (6 vertices = 2 triangles). */
  drawQuad(): void {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 6)
  }

  /** Enable scissor for a rectangle in device pixels. */
  setScissor(x: number, y: number, w: number, h: number): void {
    const gl = this.gl
    gl.enable(gl.SCISSOR_TEST)
    // GL y is bottom-up; convert from top-down CSS coordinates.
    gl.scissor(x, gl.drawingBufferHeight - y - h, w, h)
  }

  disableScissor(): void {
    this.gl.disable(this.gl.SCISSOR_TEST)
  }

  /** Clear the drawing buffer. */
  clear(r: number, g: number, b: number, a: number): void {
    const gl = this.gl
    gl.clearColor(r, g, b, a)
    gl.clear(gl.COLOR_BUFFER_BIT)
  }

  /** Bind a texture to a texture unit and return the unit index. */
  bindTexture(unit: number, texture: WebGLTexture): number {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    return unit
  }

  dispose(): void {
    this.gl.deleteBuffer(this.quadBuffer)
  }
}
