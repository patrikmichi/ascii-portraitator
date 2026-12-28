import { fragmentShader, units, vertexShader } from './shaders'

export interface Target {
  texture: WebGLTexture
  framebuffer: WebGLFramebuffer
}

type Sampler = keyof typeof units
export type Textures = Partial<Record<Sampler, WebGLTexture>>
export type Uniforms = Record<string, number | readonly number[]>

interface TextureOptions {
  filter?: number
  mipmaps?: boolean
  /** Number of layers of an array texture. */
  layers?: number
}

/** One WebGL2 context and what was made in it. It is thrown away when the context is lost. */
export function createGpu() {
  // The canvas is never drawn to: all passes draw into textures.
  const context = new OffscreenCanvas(1, 1).getContext('webgl2')
  if (!context) throw new Error('WebGL2 is not available')
  const gl: WebGL2RenderingContext = context
  const programs = new Map<string, WebGLProgram>()
  const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)

  function program(body: string): WebGLProgram {
    const cached = programs.get(body)
    if (cached) return cached
    const linked = gl.createProgram()
    const sources = [
      [gl.VERTEX_SHADER, vertexShader],
      [gl.FRAGMENT_SHADER, fragmentShader(body)],
    ] as const
    const shaders = sources.map(([type, source]) => {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(linked, shader)
      return shader
    })
    gl.linkProgram(linked)
    if (!gl.getProgramParameter(linked, gl.LINK_STATUS)) {
      const logs = shaders.map((shader) => gl.getShaderInfoLog(shader)).join('')
      throw new Error(`shader error: ${logs}${gl.getProgramInfoLog(linked)}`)
    }
    gl.useProgram(linked)
    for (const [name, unit] of Object.entries(units)) gl.uniform1i(gl.getUniformLocation(linked, name), unit)
    programs.set(body, linked)
    return linked
  }

  function texture(
    format: 'RGBA8' | 'R8' | 'RGBA8UI',
    width: number,
    height: number,
    data: ArrayBufferView | null,
    { filter = gl.NEAREST, mipmaps = false, layers }: TextureOptions = {},
  ): WebGLTexture {
    const created = gl.createTexture()
    const kind = layers === undefined ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY
    const layout = { RGBA8: gl.RGBA, R8: gl.RED, RGBA8UI: gl.RGBA_INTEGER }[format]
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(kind, created)
    gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : filter)
    gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    if (layers === undefined) {
      gl.texImage2D(kind, 0, gl[format], width, height, 0, layout, gl.UNSIGNED_BYTE, data)
    } else {
      gl.texImage3D(kind, 0, gl[format], width, height, layers, 0, layout, gl.UNSIGNED_BYTE, data)
    }
    if (mipmaps) gl.generateMipmap(kind)
    return created
  }

  function target(width: number, height: number, filter: number = gl.NEAREST): Target {
    const image = texture('RGBA8', width, height, null, { filter })
    const framebuffer = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image, 0)
    return { texture: image, framebuffer }
  }

  // Stand-ins for the samplers a pass does not use.
  const empty = texture('RGBA8', 1, 1, new Uint8Array(4))
  const emptyCells = texture('RGBA8UI', 1, 1, new Uint8Array(4))
  const emptyAtlas = texture('R8', 1, 1, new Uint8Array(1), { layers: 1 })

  /** Runs one shader over the first `size` pixels of the target. */
  function draw(
    body: string,
    /** Without one, the pass goes to the canvas. */
    into: Target | undefined,
    size: readonly [number, number],
    textures: Textures,
    uniforms: Uniforms,
    { seed, grid }: { seed: number; grid: readonly [number, number] },
  ): void {
    const used = program(body)
    gl.useProgram(used)
    for (const [name, unit] of Object.entries(units) as [Sampler, number][]) {
      gl.activeTexture(gl.TEXTURE0 + unit)
      if (name === 'u_atlas') gl.bindTexture(gl.TEXTURE_2D_ARRAY, textures[name] ?? emptyAtlas)
      else {
        const stand = name === 'u_cells' || name === 'u_colors' ? emptyCells : empty
        gl.bindTexture(gl.TEXTURE_2D, textures[name] ?? stand)
      }
    }
    for (const [name, value] of Object.entries(uniforms)) {
      const location = gl.getUniformLocation(used, name)
      if (typeof value === 'number') gl.uniform1f(location, value)
      else if (value.length === 2) gl.uniform2fv(location, value)
      else if (value.length === 3) gl.uniform3fv(location, value)
      else gl.uniform4fv(location, value)
    }
    gl.uniform1ui(gl.getUniformLocation(used, 'u_seed'), seed)
    gl.uniform2i(gl.getUniformLocation(used, 'u_grid'), ...grid)
    gl.bindFramebuffer(gl.FRAMEBUFFER, into?.framebuffer ?? null)
    gl.viewport(0, 0, ...size)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  /** When each shape was last asked about. */
  const asked = new Map<string, number>()

  /**
   * A lost context does not make reading fail, so both are checked after every read. Asking for
   * errors waits for the GPU: a drawing made over and over names its `shape`, and is asked about
   * the first time and then at most once a second.
   */
  function check(what: string, shape?: string): void {
    const trusted = shape !== undefined && performance.now() - (asked.get(shape) ?? -Infinity) < 1000
    const error = trusted ? gl.NO_ERROR : gl.getError()
    if (gl.isContextLost()) throw new Error(`the graphics context was lost at ${what}`)
    if (error !== gl.NO_ERROR) throw new Error(`WebGL error ${error} at ${what}`)
    if (shape !== undefined && !trusted) asked.set(shape, performance.now())
  }

  function release(targets: readonly Target[], textures: readonly (WebGLTexture | undefined)[]): void {
    for (const { framebuffer, texture } of targets) {
      gl.deleteFramebuffer(framebuffer)
      gl.deleteTexture(texture)
    }
    for (const each of textures) if (each) gl.deleteTexture(each)
  }

  return { gl, maxTexture, texture, target, draw, check, release }
}

export type Gpu = ReturnType<typeof createGpu>
