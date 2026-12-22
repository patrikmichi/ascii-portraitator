// One WebGL canvas of this size draws the whole image, piece by piece. A canvas
// as large as the image cannot be created at 8192px with software WebGL.
const tileSize = 1024

const vertexSource = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0);
}`

// Four differently colored quadrants with the photo in the middle. No two flips
// or rotations look alike, and one channel changes from pixel to pixel, so a
// misplaced tile shows. Row 0 of the framebuffer is the top of the image, which
// is the order readPixels returns.
const fragmentSource = `#version 300 es
precision highp float;
uniform sampler2D photo;
uniform float size;
uniform vec2 origin;
out vec4 color;
void main() {
  vec2 position = origin + gl_FragCoord.xy;
  vec2 p = position / size;
  vec2 inset = (p - 0.375) * 4.0;
  vec2 pixel = floor(position);
  float ramp = mod(pixel.x * 7.0 + pixel.y * 13.0, 256.0) / 255.0;
  if (all(greaterThanEqual(inset, vec2(0.0))) && all(lessThan(inset, vec2(1.0)))) {
    color = texture(photo, inset);
  } else if (p.y < 0.5) {
    color = p.x < 0.5 ? vec4(1.0, ramp, 0.0, 1.0) : vec4(ramp, 1.0, 0.0, 1.0);
  } else {
    color = p.x < 0.5 ? vec4(0.0, ramp, 1.0, 1.0) : vec4(1.0, 1.0, ramp, 1.0);
  }
}`

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('cannot create a shader')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  return shader
}

/** Draws the pattern over the whole canvas and returns the name of the GPU that drew it. */
export function drawTestPattern(
  target: OffscreenCanvasRenderingContext2D,
  photo: ImageBitmap,
): string {
  const gl = new OffscreenCanvas(tileSize, tileSize).getContext('webgl2')
  if (!gl) throw new Error('WebGL2 is not available')
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))

  const program = gl.createProgram()
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexSource))
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentSource))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`shader error: ${gl.getProgramInfoLog(program)} (${renderer})`)
  }
  gl.useProgram(program)

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo)

  const { width, height } = target.canvas
  gl.uniform1f(gl.getUniformLocation(program, 'size'), width)
  const origin = gl.getUniformLocation(program, 'origin')
  const tile = new ImageData(tileSize, tileSize)
  const pixels = new Uint8Array(tile.data.buffer)
  for (let y = 0; y < height; y += tileSize) {
    for (let x = 0; x < width; x += tileSize) {
      gl.uniform2f(origin, x, y)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.readPixels(0, 0, tileSize, tileSize, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      // A lost context leaves the buffer as it was instead of failing.
      const error = gl.getError()
      if (gl.isContextLost() || error !== gl.NO_ERROR) {
        const reason = gl.isContextLost() ? 'the graphics context was lost' : `WebGL error ${error}`
        throw new Error(`${reason} at tile ${x},${y} of ${width}px (${renderer})`)
      }
      target.putImageData(tile, x, y)
    }
  }
  return renderer
}
