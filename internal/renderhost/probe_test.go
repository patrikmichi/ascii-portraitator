package renderhost

import (
	"bytes"
	"context"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/chromedp/chromedp"
)

const probeScript = `(async (size, mode, tile) => {
  const born = performance.now()
  const out = {size, mode, tile, ua: navigator.userAgent.split(' ').filter(s => s.includes('Chrome'))[0]}
  let gl, stage = 'context'
  const now = () => Math.round(performance.now())
  const state = () => gl.getError() + (gl.isContextLost() ? ' LOST' : '')
  try {
    const tiled = mode.startsWith('tiles')
    const side = tiled ? tile : size
    const c = new OffscreenCanvas(side, side)
    gl = c.getContext('webgl2')
    if (!gl) throw new Error('no webgl2')
    c.addEventListener('webglcontextlost', e => out.lostEvent = (e.statusMessage || 'yes') + ' at ' + Math.round(performance.now() - born) + 'ms')
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    out.renderer = gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
    out.limits = [gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS)].join(',')
    out.buffer = gl.drawingBufferWidth + 'x' + gl.drawingBufferHeight
    out.before = state()
    const program = gl.createProgram()
    for (const [type, src] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(vec2(gl_VertexID&1,gl_VertexID>>1)*4.0-1.0,0,1);}'],
      [gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;uniform vec2 o;uniform float size;out vec4 color;void main(){vec2 p=(gl_FragCoord.xy+o)/size;color=vec4(p,0.5,1);}']]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(program, s)
    }
    gl.linkProgram(program); gl.useProgram(program)
    gl.uniform1f(gl.getUniformLocation(program, 'size'), size)
    gl.viewport(0, 0, side, side)
    const pixel = new Uint8Array(4)
    let t = now(), blob
    stage = 'draw'
    if (tiled) {
      const full = new OffscreenCanvas(size, size)
      const d = full.getContext('2d', {willReadFrequently: true})
      const data = new ImageData(side, side)
      const view = new Uint8Array(data.data.buffer)
      for (let y = 0; y < size; y += side) for (let x = 0; x < size; x += side) {
        gl.uniform2f(gl.getUniformLocation(program, 'o'), x, y)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        gl.readPixels(0, 0, side, side, gl.RGBA, gl.UNSIGNED_BYTE, view)
        d.putImageData(data, x, y)
      }
      out.drawMs = now() - t; out.afterDraw = state()
      t = now(); stage = 'encode'
      blob = await full.convertToBlob({type: 'image/png'})
      out.pixel = d.getImageData(size - 1, size - 1, 1, 1).data.join(',')
    } else {
      if (mode === 'clear' || mode === 'idle') { gl.clearColor(1, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT) } else gl.drawArrays(gl.TRIANGLES, 0, 3)
      out.drawMs = now() - t; out.afterDraw = state()
      t = now(); stage = 'sync'
      gl.readPixels(side - 1, side - 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      out.pixel = pixel.join(','); out.syncMs = now() - t; out.beforeReadback = state()
      t = now(); stage = 'readback'
      if (mode === 'readpixels') {
        const all = new Uint8Array(side * side * 4)
        gl.readPixels(0, 0, side, side, gl.RGBA, gl.UNSIGNED_BYTE, all)
        out.last = all.slice(-4).join(',')
      } else blob = await c.convertToBlob({type: 'image/png'})
    }
    out.readbackMs = now() - t
    if (blob) out.bytes = blob.size
  } catch (e) { out.failed = stage + ': ' + e.message }
  await new Promise(r => setTimeout(r, mode === 'idle' ? 3000 : 500))
  if (gl) out.after = state()
  return JSON.stringify(out)
})`

type lockedBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func TestProbe(t *testing.T) {
	if os.Getenv("PORTRAITATOR_REQUIRE_CHROME") == "" {
		t.Skip("CI only")
	}
	type variant struct {
		args string
		gpu  bool
	}
	var variants []variant
	for range 4 {
		variants = append(variants,
			variant{"16,'idle',0", true}, variant{"16,'idle',0", false},
			variant{"4096,'blob',0", true}, variant{"4096,'blob',0", false},
			variant{"4096,'tiles',1024", true}, variant{"4096,'tiles',1024", false},
			variant{"8192,'tiles',1024", false})
	}
	printed := 0
	for _, v := range variants {
		log := &lockedBuffer{}
		options := append(chromeOptions(), chromedp.Flag("enable-logging", "stderr"), chromedp.CombinedOutput(log))
		if !v.gpu {
			options = append(options, chromedp.Flag("enable-gpu", false))
		}
		alloc, cancelAlloc := chromedp.NewExecAllocator(t.Context(), options...)
		browser, cancelBrowser := chromedp.NewContext(alloc)
		err := chromedp.Do(browser)
		var out string
		start := time.Now()
		if err == nil {
			job, cancel := context.WithTimeout(browser, 90*time.Second)
			out, err = chromedp.Run(job, chromedp.Evaluate[string](probeScript+"("+v.args+")", chromedp.EvalAwaitPromise))
			cancel()
		}
		cancelBrowser()
		cancelAlloc()
		t.Logf("PROBE gpu=%v %s total=%v err=%v", v.gpu, out, time.Since(start).Round(time.Millisecond), err)
		if strings.Contains(out, "lostEvent") && printed < 3 {
			printed++
			shown := 0
			for _, line := range strings.Split(log.b.String(), "\n") {
				low := strings.ToLower(line)
				if shown < 40 && !strings.Contains(low, "display") && !strings.Contains(low, "egl") && !strings.Contains(low, "dbus") {
					t.Logf("  CHROME %.400s", line)
					shown++
				}
			}
		}
	}
}
