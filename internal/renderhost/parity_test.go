package renderhost

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/chromedp/chromedp"
)

// startVite serves the web sources, whose test harness gives a page the same
// export functions as the editor uses.
func startVite(t *testing.T) string {
	t.Helper()
	web := filepath.Join("..", "..", "web")
	script := filepath.Join("node_modules", "vite", "bin", "vite.js")
	if _, err := os.Stat(filepath.Join(web, script)); err != nil {
		if os.Getenv("PORTRAITATOR_REQUIRE_CHROME") == "" {
			t.Skipf("not run: %v", err)
		}
		t.Fatal(err)
	}
	port, err := freePort()
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	vite := exec.CommandContext(ctx, "node", script, "--host", "127.0.0.1", "--port", strconv.Itoa(port), "--strictPort")
	vite.Dir = web
	var log bytes.Buffer
	vite.Stdout, vite.Stderr = &log, &log
	if err := vite.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cancel()
		_ = vite.Wait() // it was killed
		if t.Failed() {
			t.Log(log.String())
		}
	})
	address := "http://127.0.0.1:" + strconv.Itoa(port) + "/tests/rendering/harness.html"
	for deadline := time.Now().Add(time.Minute); ; time.Sleep(100 * time.Millisecond) {
		res, err := http.Get(address)
		if err == nil {
			_, _ = io.Copy(io.Discard, res.Body)
			res.Body.Close()
			if res.StatusCode == http.StatusOK {
				return address
			}
		}
		if time.Now().After(deadline) {
			t.Fatalf("vite does not answer: %v", err)
		}
	}
}

// portraitAndMask is a face-like drawing with the mask of its subject.
func portraitAndMask(t *testing.T) (photo, mask []byte) {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 480, 600))
	subject := image.NewGray(img.Bounds())
	ellipse := func(x, y, cx, cy, rx, ry int) bool {
		dx, dy := float64(x-cx)/float64(rx), float64(y-cy)/float64(ry)
		return dx*dx+dy*dy <= 1
	}
	for y := range 600 {
		for x := range 480 {
			c := color.NRGBA{uint8(x / 3), uint8(y / 4), 120, 255}
			switch {
			case ellipse(x, y, 195, 230, 20, 12), ellipse(x, y, 285, 230, 20, 12), ellipse(x, y, 240, 340, 45, 14):
				c = color.NRGBA{40, 30, 35, 255}
			case ellipse(x, y, 240, 260, 120, 160):
				c = color.NRGBA{214, 160, 130, 255}
			case ellipse(x, y, 240, 640, 220, 200):
				c = color.NRGBA{45, 60, 110, 255}
			}
			img.SetNRGBA(x, y, c)
			if ellipse(x, y, 240, 260, 120, 160) || ellipse(x, y, 240, 640, 220, 200) {
				subject.SetGray(x, y, color.Gray{255})
			}
		}
	}
	encode := func(img image.Image) []byte {
		var buf bytes.Buffer
		if err := png.Encode(&buf, img); err != nil {
			t.Fatal(err)
		}
		return buf.Bytes()
	}
	return encode(img), encode(subject)
}

// The same photo, mask and recipe give the same pixels from the binary as from
// the export function of the editor, in one Chrome.
func TestSameImageAsTheEditorExport(t *testing.T) {
	requireChrome(t)
	harness := startVite(t)
	photo, mask := portraitAndMask(t)
	host := newHost(t)

	// The editor's side: its own decoding, mask import, face search and export.
	const export = `(async (photo, mask, recipe, turn, picture) => {
		const { engine, effects, output, decode, detectFaces } = window.studio
		const { importedProvider } = await import('/src/masking/index.ts')
		const { decodeImage } = await import('/src/masking/decode.ts')
		const { decodePicture } = await import('/src/editor/background/picture.ts')
		const { subjectCrop } = await import('/src/headless/photo.ts')
		const blob = async (data) => (await fetch('data:image/png;base64,' + data)).blob()
		const signal = new AbortController().signal
		const image = await decodeImage(await blob(photo))
		const subject = await importedProvider(await blob(mask)).mask(image, signal)
		// The crop is in the turned picture.
		const upright = engine.turnedPhoto({ image, mask: subject, turn })
		const cut = new ImageData(new Uint8ClampedArray(upright.image.data), upright.image.width, upright.image.height)
		for (let i = 0; i < upright.mask.data.length; i++) cut.data[i * 4 + 3] = (cut.data[i * 4 + 3] * upright.mask.data[i]) / 255
		const faces = await detectFaces(image, signal)
		const renderer = engine.createRenderer(effects.registry)
		const { blob: png } = await output.renderPng(
			renderer,
			{ image, mask: subject, faces, turn, crop: subjectCrop(cut, '4:5'), picture: picture && (await decodePicture(await blob(picture))) },
			effects.parseRecipe(recipe),
			{ size: '2k' },
		)
		const bytes = new Uint8Array(await png.arrayBuffer())
		let binary = ''
		for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
		return btoa(binary)
	})`

	// Larger than a picture is kept at, so that both sides have to make it smaller the same way.
	picture := image.NewNRGBA(image.Rect(0, 0, 5000, 3000))
	for y := range 3000 {
		for x := range 5000 {
			picture.SetNRGBA(x, y, color.NRGBA{uint8(x / 20), uint8((x/40 + y/30) * 3), uint8(y / 12), 255})
		}
	}
	var wide bytes.Buffer
	if err := png.Encode(&wide, picture); err != nil {
		t.Fatal(err)
	}

	for name, drawn := range map[string]struct {
		recipe  string
		turn    Turn
		picture []byte
	}{
		"ascii": {recipe: `{"version": 1, "style": {"id": "ascii"}, "faceDetail": 0.8}`},
		"layers": {recipe: `{"version": 1, "style": {"id": "halftone"}, "backdrop": "blurred",
			"post": [{"id": "grain"}, {"id": "outline"}]}`},
		"turned before a picture": {
			recipe:  `{"version": 1, "style": {"id": "ascii"}, "backdrop": "picture"}`,
			turn:    Turn{Rotate: 90, FlipX: true, Straighten: 7},
			picture: wide.Bytes(),
		},
	} {
		recipe := drawn.recipe
		t.Run(name, func(t *testing.T) {
			result, err := host.Render(t.Context(), Job{
				Photo: photo, Mask: mask, Size: 2000, Aspect: "4:5", Recipe: json.RawMessage(recipe),
				Turn: drawn.turn, Picture: drawn.picture,
			})
			if err != nil {
				t.Fatal(err)
			}

			tab, closeTab := chromedp.NewContext(host.browser)
			defer closeTab()
			if err := chromedp.Do(tab, chromedp.Navigate(harness)); err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithTimeout(tab, 3*time.Minute)
			defer cancel()
			if _, err := chromedp.Run(ctx, chromedp.Poll[bool]("window.studio !== undefined")); err != nil {
				t.Fatal(err)
			}
			arguments, err := json.Marshal([]any{
				base64.StdEncoding.EncodeToString(photo), base64.StdEncoding.EncodeToString(mask), json.RawMessage(recipe),
				drawn.turn, base64.StdEncoding.EncodeToString(drawn.picture),
			})
			if err != nil {
				t.Fatal(err)
			}
			encoded, err := chromedp.Run(ctx, chromedp.Evaluate[string](
				export+"(..."+string(arguments)+")", chromedp.EvalAwaitPromise))
			if err != nil {
				t.Fatal(err)
			}
			editor, err := base64.StdEncoding.DecodeString(encoded)
			if err != nil {
				t.Fatal(err)
			}
			comparePixels(t, result.Files[0].Data, editor)
		})
	}
}

func comparePixels(t *testing.T, got, want []byte) {
	t.Helper()
	decode := func(data []byte) image.Image {
		img, err := png.Decode(bytes.NewReader(data))
		if err != nil {
			t.Fatal(err)
		}
		return img
	}
	a, b := decode(got), decode(want)
	if a.Bounds() != b.Bounds() || a.Bounds().Size() != image.Pt(1600, 2000) {
		t.Fatalf("sizes %v and %v, want 1600 x 2000", a.Bounds(), b.Bounds())
	}
	different, colors := 0, map[color.Color]bool{}
	for y := range a.Bounds().Dy() {
		for x := range a.Bounds().Dx() {
			if a.At(x, y) != b.At(x, y) {
				different++
			}
			colors[a.At(x, y)] = true
		}
	}
	if different > 0 {
		t.Errorf("%d pixels differ", different)
	}
	// Two blank images would be equal too.
	if len(colors) < 20 {
		t.Errorf("the image has only %d colors", len(colors))
	}
}
