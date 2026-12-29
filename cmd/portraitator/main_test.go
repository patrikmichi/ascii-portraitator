// The tests run the built program, with its web app, in an installed Chrome.
package main

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/png"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/patrikmichi/ascii-portraitator/internal/webui"
)

var binary string

func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "portraitator-test-")
	if err != nil {
		panic(err)
	}
	binary = filepath.Join(dir, "portraitator")
	if runtime.GOOS == "windows" {
		binary += ".exe"
	}
	build := exec.Command("go", "build", "-o", binary, ".")
	build.Stdout, build.Stderr = os.Stdout, os.Stderr
	if err := build.Run(); err != nil {
		panic(err)
	}
	code := m.Run()
	_ = os.RemoveAll(dir)
	os.Exit(code)
}

type ran struct {
	code   int
	stdout string
	stderr string
}

// command runs the program in dir, without a key unless env gives one.
func command(t *testing.T, dir string, env []string, args ...string) ran {
	t.Helper()
	cmd := exec.Command(binary, args...)
	cmd.Dir = dir
	cmd.Env = append(append(os.Environ(), "FAL_KEY="), env...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	err := cmd.Run()
	var exit *exec.ExitError
	if err != nil && !errors.As(err, &exit) {
		t.Fatal(err)
	}
	return ran{cmd.ProcessState.ExitCode(), stdout.String(), stderr.String()}
}

var chromeOnce = sync.OnceValue(func() ran {
	dir, err := os.MkdirTemp("", "portraitator-probe-")
	if err != nil {
		return ran{code: 1, stderr: err.Error()}
	}
	defer os.RemoveAll(dir)
	photo := filepath.Join(dir, "photo.png")
	var buf bytes.Buffer
	if err := png.Encode(&buf, person()); err != nil {
		return ran{code: 1, stderr: err.Error()}
	}
	if err := os.WriteFile(photo, buf.Bytes(), 0o600); err != nil {
		return ran{code: 1, stderr: err.Error()}
	}
	cmd := exec.Command(binary, "render", photo, "--size", "200", "--out", dir)
	output, err := cmd.CombinedOutput()
	if err != nil {
		return ran{code: cmd.ProcessState.ExitCode(), stderr: string(output)}
	}
	return ran{}
})

// requireChrome skips when this machine cannot render, unless
// PORTRAITATOR_REQUIRE_CHROME says that it must, as CI does.
func requireChrome(t *testing.T) {
	t.Helper()
	probe := chromeOnce()
	if probe.code == 0 {
		return
	}
	_, webBuild := fs.Stat(webui.Files(), "headless.html")
	if os.Getenv("PORTRAITATOR_REQUIRE_CHROME") == "" && (probe.code == 3 || webBuild != nil) {
		t.Skipf("not run: %s", probe.stderr)
	}
	t.Fatalf("cannot render: exit %d: %s", probe.code, probe.stderr)
}

// person is a head and shoulders on a transparent background.
func person() *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, 90, 90))
	for y := range 90 {
		for x := range 90 {
			dx, dy := float64(x-45)/20, float64(y-37)/28
			switch {
			case dx*dx+dy*dy <= 1:
				img.SetNRGBA(x, y, color.NRGBA{0xE4, 0xA8, 0x78, 255})
			case y >= 62 && y <= 87 && x >= 25-(y-62)/2 && x <= 65+(y-62)/2:
				img.SetNRGBA(x, y, color.NRGBA{0x25, 0x25, 0x2A, 255})
			}
		}
	}
	return img
}

func writePNG(t *testing.T, path string, img image.Image) {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, buf.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
}

func readPNG(t *testing.T, path string) image.Image {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatalf("%s: %v", path, err)
	}
	return img
}

var scene = color.NRGBA{200, 50, 75, 255}

// workspaceWithPhotos makes a workspace, whose name has a space, and a photo
// just outside it.
func workspaceWithPhotos(t *testing.T) (root, workspace string) {
	t.Helper()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	workspace = filepath.Join(root, "portrait workspace")
	if err := os.Mkdir(workspace, 0o755); err != nil {
		t.Fatal(err)
	}
	writePNG(t, filepath.Join(workspace, "test photo.png"), person())
	writePNG(t, filepath.Join(root, "outside.png"), person())
	flat := image.NewNRGBA(image.Rect(0, 0, 120, 60))
	for i := 0; i < len(flat.Pix); i += 4 {
		copy(flat.Pix[i:], []byte{scene.R, scene.G, scene.B, scene.A})
	}
	writePNG(t, filepath.Join(workspace, "scene.png"), flat)
	return root, workspace
}

func noChrome(t *testing.T) string {
	return "PORTRAITATOR_CHROME=" + filepath.Join(t.TempDir(), "no-chrome")
}

func TestWithoutChrome(t *testing.T) {
	requireChrome(t)
	_, workspace := workspaceWithPhotos(t)

	got := command(t, workspace, []string{noChrome(t)}, "render", "test photo.png")
	if got.code != 3 || !strings.Contains(got.stderr, "install Google Chrome or Chromium") {
		t.Errorf("render: exit %d: %s", got.code, got.stderr)
	}
	if _, err := os.Stat(filepath.Join(workspace, "portraits")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("a portraits folder was made: %v", err)
	}
}

func TestRenderCommand(t *testing.T) {
	requireChrome(t)
	_, workspace := workspaceWithPhotos(t)
	render := func(args ...string) ran {
		t.Helper()
		got := command(t, workspace, nil, args...)
		if got.code != 0 {
			t.Fatalf("%q: exit %d: %s", args, got.code, got.stderr)
		}
		return got
	}
	size := func(name string) image.Point {
		return readPNG(t, filepath.Join(workspace, "portraits", name)).Bounds().Size()
	}
	lines := func(got ran) []string { return strings.Fields(strings.ReplaceAll(got.stdout, "test photo", "photo")) }

	got := render("render", "test photo.png")
	if want := filepath.Join("portraits", "photo-dither.png"); !slices.Equal(lines(got), []string{want}) {
		t.Errorf("stdout %q, want %q", got.stdout, want)
	}
	if size("test photo-dither.png") != image.Pt(2000, 2000) {
		t.Error("the default size is not 2000")
	}

	got = render("render", "test photo.png", "--style", "ascii", "--text", "--size", "600", "--columns", "40",
		"--aspect", "4:5", "--preset", "navy", "--set", "grain.amount=0.3", "--set", "contrast.contrast=0.2")
	if len(lines(got)) != 1 || size("test photo-ascii.png") != image.Pt(480, 600) {
		t.Errorf("ascii: %q", got.stdout)
	}
	text, err := os.ReadFile(filepath.Join(workspace, "portraits", "test photo-ascii.txt"))
	if err != nil || len(strings.Split(string(text), "\n")[0]) != 40 {
		t.Errorf("text: %v", err)
	}

	got = render("render", "test photo.png", "--style", "dense", "--size", "200", "--format", "svg", "--set", "vignette.amount=0.4")
	if !strings.Contains(got.stdout, "photo-dense.svg") || !strings.Contains(got.stderr, "Post effects are not part of SVG.") {
		t.Errorf("svg: %q %q", got.stdout, got.stderr)
	}

	palettes := `{"default": "mine", "presets": {"mine": {"background": "moss", "ink": "white"}}, "aliases": {"moss": "#204020"}}`
	if err := os.WriteFile(filepath.Join(workspace, "palettes.json"), []byte(palettes), 0o600); err != nil {
		t.Fatal(err)
	}
	render("render", "test photo.png", "--palettes", "palettes.json", "--style", "full-block", "--size", "200", "--matte", "keep", "--aspect", "original")
	corner := color.NRGBAModel.Convert(readPNG(t, filepath.Join(workspace, "portraits", "test photo-full-block.png")).At(1, 1))
	if want := (color.NRGBA{0x20, 0x40, 0x20, 255}); corner != want {
		t.Errorf("background %v, want %v", corner, want)
	}

	recipe := `{"version": 1, "style": {"id": "braille"}, "backdrop": "transparent"}`
	if err := os.WriteFile(filepath.Join(workspace, "look.json"), []byte(recipe), 0o600); err != nil {
		t.Fatal(err)
	}
	render("render", "test photo.png", "--recipe", "look.json", "--size", "300")
	if _, _, _, alpha := readPNG(t, filepath.Join(workspace, "portraits", "test photo-braille.png")).At(0, 0).RGBA(); alpha != 0 {
		t.Error("the recipe's transparent backdrop was not used")
	}
	got = render("render", "test photo.png", "--look", "a-classic", "--size", "300")
	if !strings.Contains(got.stdout, "photo-a-classic.png") {
		t.Errorf("look: %q", got.stdout)
	}

	got = render("grid", "test photo.png", "--columns", "60", "--out", "grids")
	if !strings.Contains(got.stdout, "photo-3x2-4k.png") {
		t.Errorf("grid: %q", got.stdout)
	}
	if s := readPNG(t, filepath.Join(workspace, "grids", "test photo-3x2-4k.png")).Bounds().Size(); s != image.Pt(4096, 2833) {
		t.Errorf("grid size %v", s)
	}
	render("render", "test photo.png", "--grid", "--grid-styles", "braille,halftone,crosshatch,hex-mosaic,poster-ink,dense")

	got = render("render", "test photo.png", "--style", "all", "--size", "200", "--text", "--out", "all")
	images, err := filepath.Glob(filepath.Join(workspace, "all", "*.png"))
	if err != nil || len(images) < 40 || len(lines(got)) != len(images) {
		t.Errorf("all styles: %d images, %v", len(images), err)
	}
	for name, has := range map[string]bool{"ascii": true, "braille": true, "word-fill": true, "dither": false} {
		_, err := os.Stat(filepath.Join(workspace, "all", "test photo-"+name+".txt"))
		if (err == nil) != has {
			t.Errorf("text of %s: %v", name, err)
		}
	}

	recipes := map[string]string{"no-color.json": `{"version": 1, "style": {"id": "ascii"}, "color": null}`}
	for name, recipe := range recipes {
		if err := os.WriteFile(filepath.Join(workspace, name), []byte(recipe), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	refuse := func(code int, want string, args ...string) {
		t.Helper()
		got := command(t, workspace, nil, append([]string{"render", "test photo.png", "--out", "refused"}, args...)...)
		if got.code != code || !strings.Contains(got.stderr, want) {
			t.Errorf("%q: exit %d: %s, want %d with %q", args, got.code, got.stderr, code, want)
		}
	}
	// What the options ask for is wrong.
	for want, args := range map[string][]string{
		"Choose from":           {"--style", "crayon"},
		"Unknown look":          {"--look", "nothing"},
		"Unknown preset":        {"--preset", "nothing"},
		"style.params.columns":  {"--columns", "400"},
		"adjust.nothing":        {"--set", "brightness.nothing=1"},
		"Unknown effect":        {"--set", "nothing.amount=1"},
		"post[0].params.amount": {"--set", "grain.amount=7"},
		"opaque hex color":      {"--ink", "no-such-color"},
		"model folder":          {"--model", "absent", "--matte", "person"},
		"no SVG form":           {"--style", "all", "--format", "svg"},
		"color: must be":        {"--recipe", "no-color.json"},
	} {
		refuse(2, want, args...)
	}
	// The files are what cannot be drawn.
	refuse(1, "same dimensions", "--mask", "scene.png")
	refuse(1, "screen", "--matte", "key", "--key", "#00FF00")
}

// Only the options that a cutout goes by can make it refuse.
func TestUnusedCutoutOptions(t *testing.T) {
	requireChrome(t)
	_, workspace := workspaceWithPhotos(t)
	white := image.NewGray(image.Rect(0, 0, 120, 60))
	for i := range white.Pix {
		white.Pix[i] = 255
	}
	writePNG(t, filepath.Join(workspace, "white.png"), white)
	for _, test := range []struct {
		code int
		args []string
	}{
		{0, []string{"test photo.png", "--matte", "keep", "--model", "missing"}},
		{0, []string{"test photo.png", "--model", "missing", "--key", "no-such-color"}},
		{0, []string{"scene.png", "--mask", "white.png", "--model", "missing", "--key", "no-such-color"}},
		{0, []string{"scene.png", "--matte", "keep", "--key", "no-such-color"}},
		{2, []string{"scene.png", "--model", "missing"}},
		{2, []string{"scene.png", "--key", "no-such-color"}},
		{2, []string{"test photo.png", "--matte", "key", "--key", "no-such-color"}},
	} {
		got := command(t, workspace, nil, append([]string{"render", "--size", "200"}, test.args...)...)
		if got.code != test.code {
			t.Errorf("%q: exit %d: %s, want %d", test.args, got.code, got.stderr, test.code)
		}
	}
}

// A long subject is framed by its own bounds, not by a square around them.
func TestWideSubject(t *testing.T) {
	requireChrome(t)
	dir := t.TempDir()
	img := image.NewNRGBA(image.Rect(0, 0, 500, 100))
	for y := 40; y < 60; y++ {
		for x := 20; x < 480; x++ {
			img.SetNRGBA(x, y, color.NRGBA{0xE4, 0xA8, 0x78, 255})
		}
	}
	writePNG(t, filepath.Join(dir, "wide.png"), img)
	got := command(t, dir, nil, "render", "wide.png", "--aspect", "original", "--size", "1000")
	if got.code != 0 {
		t.Fatalf("exit %d: %s", got.code, got.stderr)
	}
	if size := readPNG(t, filepath.Join(dir, "portraits", "wide-dither.png")).Bounds().Size(); size != image.Pt(1000, 200) {
		t.Errorf("size %v", size)
	}
}

// A setting of a style changes that style's panel and no other.
func TestGridSettings(t *testing.T) {
	requireChrome(t)
	_, workspace := workspaceWithPhotos(t)
	draw := func(out string, args ...string) image.Image {
		t.Helper()
		got := command(t, workspace, nil, append([]string{"grid", "test photo.png", "--out", out}, args...)...)
		if got.code != 0 {
			t.Fatalf("%q: exit %d: %s", args, got.code, got.stderr)
		}
		return readPNG(t, filepath.Join(workspace, out, "test photo-3x2-4k.png"))
	}
	plain, inverted := draw("plain"), draw("inverted", "--set", "ascii.invert=true")
	// The panels are 1280 pixels square, three in a row; ascii is the first.
	same := func(left, top int) bool {
		for y := top; y < top+1280; y++ {
			for x := left; x < left+1280; x++ {
				if plain.At(x, y) != inverted.At(x, y) {
					return false
				}
			}
		}
		return true
	}
	if same(43, 38) {
		t.Error("the ascii panel did not change")
	}
	if !same(43+1365, 38) {
		t.Error("the dither panel changed")
	}
	got := command(t, workspace, nil, "render", "test photo.png", "--style", "all", "--size", "200",
		"--set", "ascii.invert=true", "--out", "all")
	if got.code != 0 {
		t.Errorf("all styles: exit %d: %s", got.code, got.stderr)
	}
}

const (
	portraitPhoto = "../../web/tests/masking/portrait.jpg"
	modnetModel   = "../../web/public/models/modnet-fp16-fa2fa546.onnx"
	// A cutout through a recipe that shows it: nothing behind the subject.
	transparent = `{"version": 1, "style": {"id": "full-block"}, "backdrop": "transparent", "color": {"mode": "photo"}}`
)

func cutoutWorkspace(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	photo, err := os.ReadFile(portraitPhoto)
	if err != nil {
		t.Fatal(err)
	}
	for name, data := range map[string][]byte{"portrait.jpg": photo, "transparent.json": []byte(transparent)} {
		if err := os.WriteFile(filepath.Join(dir, name), data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func assertCutOut(t *testing.T, path string) {
	t.Helper()
	img := readPNG(t, path)
	size := img.Bounds().Size()
	clear, solid := 0, 0
	for y := range size.Y {
		for x := range size.X {
			switch _, _, _, alpha := img.At(x, y).RGBA(); alpha {
			case 0:
				clear++
			case 0xffff:
				solid++
			}
		}
	}
	if total := size.X * size.Y; clear < total/20 || solid < total/5 {
		t.Errorf("%d clear and %d solid pixels of %d", clear, solid, total)
	}
}

// falProxy stands between the program and every HTTPS host, lets nothing
// through and notes who was asked for.
func falProxy(t *testing.T) (env []string, asked func() []string) {
	t.Helper()
	var mu sync.Mutex
	var hosts []string
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if host, _, err := net.SplitHostPort(r.Host); err == nil && strings.Contains(host, "fal") {
			mu.Lock()
			hosts = append(hosts, host)
			mu.Unlock()
		}
		w.WriteHeader(http.StatusForbidden)
	}))
	t.Cleanup(proxy.Close)
	return []string{"HTTPS_PROXY=" + proxy.URL, "HTTP_PROXY=", "NO_PROXY=127.0.0.1,localhost"}, func() []string {
		mu.Lock()
		defer mu.Unlock()
		return slices.Clone(hosts)
	}
}

func TestFalOnlyWhenNamed(t *testing.T) {
	requireChrome(t)
	dir := cutoutWorkspace(t)
	proxy, asked := falProxy(t)
	const secret = "id-42:never-shown"
	env := append(proxy, "FAL_KEY="+secret)

	for _, args := range [][]string{{"--matte", "auto"}, {"--matte", "person"}} {
		args = append([]string{"render", "portrait.jpg", "--recipe", "transparent.json", "--size", "600"}, args...)
		got := command(t, dir, env, args...)
		if got.code != 0 {
			t.Fatalf("%q: exit %d: %s", args, got.code, got.stderr)
		}
	}
	// The built-in model drew the last one.
	assertCutOut(t, filepath.Join(dir, "portraits", "portrait-full-block.png"))
	if hosts := asked(); len(hosts) != 0 {
		t.Fatalf("without a fal: model, %v was asked", hosts)
	}

	got := command(t, dir, env, "render", "portrait.jpg", "--model", "fal:fal-ai/imageutils/rembg")
	if got.code != 1 || !strings.Contains(got.stderr, "fal.ai cannot be reached") {
		t.Errorf("exit %d: %s", got.code, got.stderr)
	}
	if hosts := asked(); !slices.Equal(hosts, []string{"queue.fal.run"}) {
		t.Errorf("asked %v", hosts)
	}
	if strings.Contains(got.stdout+got.stderr, secret) {
		t.Errorf("the key was shown: %s%s", got.stdout, got.stderr)
	}
}

// A recipe that names a style by its alias keeps its settings in that style's panel.
func TestGridOfAnAliasRecipe(t *testing.T) {
	requireChrome(t)
	_, workspace := workspaceWithPhotos(t)
	panel := func(name, style string) []color.Color {
		t.Helper()
		recipe := `{"version": 1, "style": ` + style + `}`
		if err := os.WriteFile(filepath.Join(workspace, name+".json"), []byte(recipe), 0o600); err != nil {
			t.Fatal(err)
		}
		got := command(t, workspace, nil, "grid", "test photo.png", "--recipe", name+".json", "--out", name)
		if got.code != 0 {
			t.Fatalf("%s: exit %d: %s", name, got.code, got.stderr)
		}
		img := readPNG(t, filepath.Join(workspace, name, "test photo-3x2-4k.png"))
		// The ascii panel is the first, 1280 pixels square.
		pixels := make([]color.Color, 0, 1280*1280)
		for y := 38; y < 38+1280; y++ {
			for x := 43; x < 43+1280; x++ {
				pixels = append(pixels, img.At(x, y))
			}
		}
		return pixels
	}
	alias := panel("alias", `{"id": "dense", "params": {"set": "digits"}}`)
	written := panel("written", `{"id": "ascii", "params": {"columns": 228, "set": "digits"}}`)
	if !slices.Equal(alias, written) {
		t.Error("the ascii panel lost the settings of the recipe")
	}
}

// A job that cannot be drawn is refused before its photo is sent to be cut out.
func TestRefusedJobsAreNotPaidFor(t *testing.T) {
	requireChrome(t)
	dir := cutoutWorkspace(t)
	proxy, asked := falProxy(t)
	env := append(proxy, "FAL_KEY=id-42:never-shown")
	upper := `{"version": 1, "style": {"id": "ascii"}, "layers": [{"style": {"id": "ascii", "params": {"custom": " 漢"}}}]}`
	if err := os.WriteFile(filepath.Join(dir, "upper.json"), []byte(upper), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, args := range [][]string{
		{"--recipe", "upper.json"},
		{"--grid", "--columns", "400"},
		{"--grid", "--set", "voxel.nothing=1"},
		{"--grid", "--grid-styles", "ascii,dither,voxel,pixel,half-block,crayon"},
		{"--style", "all", "--columns", "400"},
		{"--style", "all", "--format", "svg"},
		{"--style", "dither", "--format", "text"},
		{"--style", "ascii", "--set", "ascii.custom= 漢"},
		{"--style", "ascii", "--columns", "400"},
		// A file that is no picture.
		{"--picture", "transparent.json"},
	} {
		args = append([]string{"render", "portrait.jpg", "--model", "fal:fal-ai/imageutils/rembg"}, args...)
		if got := command(t, dir, env, args...); got.code != 2 {
			t.Errorf("%q: exit %d: %s", args, got.code, got.stderr)
		}
	}
	if hosts := asked(); len(hosts) != 0 {
		t.Errorf("%v was asked", hosts)
	}
}

func TestFolderModel(t *testing.T) {
	requireChrome(t)
	dir := cutoutWorkspace(t)
	data := t.TempDir()
	env := []string{"XDG_DATA_HOME=" + data}
	switch runtime.GOOS {
	case "windows":
		env = []string{"LOCALAPPDATA=" + data}
	case "darwin":
		env = []string{"HOME=" + data}
	}
	model, err := filepath.Abs(modnetModel)
	if err != nil {
		t.Fatal(err)
	}
	if got := command(t, dir, env, "models", "add", model, "--id", "mine", "--input-size", "512"); got.code != 0 {
		t.Fatalf("add: %s", got.stderr)
	}
	for _, name := range []string{"mine", "folder:mine"} {
		got := command(t, dir, env, "render", "portrait.jpg", "--recipe", "transparent.json", "--size", "600",
			"--matte", "person", "--model", name)
		if got.code != 0 {
			t.Fatalf("render with %s: %s", name, got.stderr)
		}
		assertCutOut(t, filepath.Join(dir, "portraits", "portrait-full-block.png"))
	}
}

func TestEditorCommand(t *testing.T) {
	if _, err := fs.Stat(webui.Files(), "index.html"); err != nil {
		if os.Getenv("PORTRAITATOR_REQUIRE_CHROME") == "" {
			t.Skip("there is no web build")
		}
		t.Fatal(err)
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	listener.Close()

	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	cmd := exec.CommandContext(ctx, binary, "--no-browser", "--port", strconv.Itoa(port))
	cmd.Env = append(os.Environ(), "FAL_KEY=not-a-key")
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		cancel()
		_ = cmd.Wait() // it was killed
	}()
	lines := bufio.NewScanner(stdout)
	var link string
	for link == "" && lines.Scan() {
		if _, after, found := strings.Cut(lines.Text(), "within a minute: "); found {
			link = after
		}
	}
	if link == "" {
		t.Fatal("no link was printed")
	}
	res, err := http.Get(link)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(body), "sessionStorage.setItem") {
		t.Errorf("the link does not open the app with access: %.200s", body)
	}
}
