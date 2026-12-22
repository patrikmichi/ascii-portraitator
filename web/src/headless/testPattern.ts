const vertexSource = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0);
}`

// Red, green, blue and white quadrants with the photo in the middle. No two
// flips or rotations look alike, so orientation errors show in the pixels.
const fragmentSource = `#version 300 es
precision highp float;
uniform sampler2D photo;
uniform float size;
out vec4 color;
void main() {
  vec2 p = vec2(gl_FragCoord.x, size - gl_FragCoord.y) / size;
  vec2 inset = (p - 0.375) * 4.0;
  if (all(greaterThanEqual(inset, vec2(0.0))) && all(lessThan(inset, vec2(1.0)))) {
    color = texture(photo, inset);
  } else if (p.y < 0.5) {
    color = p.x < 0.5 ? vec4(1.0, 0.0, 0.0, 1.0) : vec4(0.0, 1.0, 0.0, 1.0);
  } else {
    color = p.x < 0.5 ? vec4(0.0, 0.0, 1.0, 1.0) : vec4(1.0);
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
export function drawTestPattern(canvas: OffscreenCanvas, photo: ImageBitmap): string {
  const gl = canvas.getContext('webgl2')
  if (!gl) throw new Error('WebGL2 is not available')
  if (gl.drawingBufferWidth !== canvas.width || gl.drawingBufferHeight !== canvas.height) {
    throw new Error(`this GPU cannot draw ${canvas.width} x ${canvas.height} pixels`)
  }

  const program = gl.createProgram()
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexSource))
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentSource))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`shader error: ${gl.getProgramInfoLog(program)}`)
  }
  gl.useProgram(program)

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo)

  gl.uniform1f(gl.getUniformLocation(program, 'size'), canvas.width)
  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.drawArrays(gl.TRIANGLES, 0, 3)

  const info = gl.getExtension('WEBGL_debug_renderer_info')
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
}
