package renderhost

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/png"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"testing/iotest"
	"time"

	"github.com/chromedp/chromedp"
)

var (
	cyan    = color.NRGBA{0, 255, 255, 255}
	magenta = color.NRGBA{255, 0, 255, 255}
	yellow  = color.NRGBA{255, 255, 0, 255}
	gray    = color.NRGBA{96, 128, 160, 255}
)

// photo is a 2 x 2 image with a different color in every pixel.
func photo(t *testing.T) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 2, 2))
	img.SetNRGBA(0, 0, cyan)
	img.SetNRGBA(1, 0, magenta)
	img.SetNRGBA(0, 1, yellow)
	img.SetNRGBA(1, 1, gray)
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// requireChrome skips when this machine cannot render, unless
// PORTRAITATOR_REQUIRE_CHROME says that it must, as CI does.
func requireChrome(t *testing.T) {
	t.Helper()
	_, err := Render(t.Context(), bytes.NewReader(photo(t)), 16)
	switch {
	case err == nil:
	case os.Getenv("PORTRAITATOR_REQUIRE_CHROME") == "" && (errors.Is(err, ErrNoChrome) || errors.Is(err, ErrNoWebBuild)):
		t.Skipf("not run: %v", err)
	default:
		t.Fatal(err)
	}
}

// chromeProcesses returns the processes that use a temporary profile made by
// chromedp, by process ID. Chrome names the profile to each of its children.
func chromeProcesses(t *testing.T) map[string]string {
	t.Helper()
	var lines []string
	switch runtime.GOOS {
	case "linux":
		paths, err := filepath.Glob("/proc/[0-9]*/cmdline")
		if err != nil {
			t.Fatal(err)
		}
		for _, path := range paths {
			// A process can exit between the listing and the read.
			if cmdline, err := os.ReadFile(path); err == nil {
				lines = append(lines, filepath.Base(filepath.Dir(path))+" "+strings.ReplaceAll(string(cmdline), "\x00", " "))
			}
		}
	default:
		command := exec.Command("ps", "-axww", "-o", "pid=,command=")
		if runtime.GOOS == "windows" {
			command = exec.Command("powershell", "-NoProfile", "-Command",
				`Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }`)
		}
		out, err := command.Output()
		if err != nil {
			t.Fatalf("list processes: %v", err)
		}
		lines = strings.Split(string(out), "\n")
	}

	processes := map[string]string{}
	for _, line := range lines {
		if pid, cmdline, ok := strings.Cut(strings.TrimSpace(line), " "); ok && strings.Contains(cmdline, "chromedp-runner") {
			processes[pid] = cmdline
		}
	}
	return processes
}

func started(t *testing.T, before map[string]string) []string {
	t.Helper()
	var found []string
	for pid, cmdline := range chromeProcesses(t) {
		if _, ok := before[pid]; !ok {
			found = append(found, pid+" "+cmdline)
		}
	}
	return found
}

// expectNoneLeft waits a moment, because the system ends processes after their
// parent has already seen them close.
func expectNoneLeft(t *testing.T, before map[string]string) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		left := started(t, before)
		if len(left) == 0 {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("Chrome processes still running:\n%s", strings.Join(left, "\n"))
		}
		time.Sleep(100 * time.Millisecond)
	}
}

// expected is the color of one pixel of the pattern around photo.
func expected(x, y, size int) color.NRGBA {
	left, top := x < size/2, y < size/2
	insetStart, cell := size*3/8, size/8
	if x >= insetStart && x < insetStart+2*cell && y >= insetStart && y < insetStart+2*cell {
		return [2][2]color.NRGBA{{cyan, magenta}, {yellow, gray}}[(y-insetStart)/cell][(x-insetStart)/cell]
	}
	ramp := uint8(x*7 + y*13)
	switch {
	case top && left:
		return color.NRGBA{255, ramp, 0, 255}
	case top:
		return color.NRGBA{ramp, 255, 0, 255}
	case left:
		return color.NRGBA{0, ramp, 255, 255}
	default:
		return color.NRGBA{255, 255, ramp, 255}
	}
}

// checkRender renders the pattern and compares every pixel, which includes both
// sides of each border between the tiles it was drawn in.
func checkRender(t *testing.T, size int) {
	t.Helper()
	requireChrome(t)
	before := chromeProcesses(t)

	start := time.Now()
	result, err := Render(t.Context(), bytes.NewReader(photo(t)), size)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("%dpx render: %v in the page, %v with Chrome start and exit, drawn by %s",
		size, result.Duration, time.Since(start).Round(time.Millisecond), result.Renderer)
	expectNoneLeft(t, before)

	img, err := png.Decode(bytes.NewReader(result.PNG))
	if err != nil {
		t.Fatal(err)
	}
	if got := img.Bounds().Size(); got != image.Pt(size, size) {
		t.Fatalf("size = %v", got)
	}
	wrong := 0
	for y := range size {
		for x := range size {
			got := color.NRGBAModel.Convert(img.At(x, y)).(color.NRGBA)
			if want := expected(x, y, size); !near(got, want) {
				if wrong < 10 {
					t.Errorf("pixel (%d, %d) = %v, want %v", x, y, got, want)
				}
				wrong++
			}
		}
	}
	if wrong > 0 {
		t.Errorf("%d wrong pixels", wrong)
	}
}

func TestRender4096(t *testing.T) { checkRender(t, 4096) }

// The largest export size.
func TestRender8192(t *testing.T) { checkRender(t, 8192) }

func near(a, b color.NRGBA) bool {
	close := func(x, y uint8) bool { return max(x, y)-min(x, y) <= 2 }
	return close(a.R, b.R) && close(a.G, b.G) && close(a.B, b.B) && close(a.A, b.A)
}

func TestRenderPageError(t *testing.T) {
	requireChrome(t)
	before := chromeProcesses(t)

	_, err := Render(t.Context(), strings.NewReader("not an image"), 16)
	var exception *chromedp.ExceptionError
	if !errors.As(err, &exception) {
		t.Fatalf("error = %v, want an exception from the page", err)
	}
	expectNoneLeft(t, before)
}

func TestRenderWithoutWebGL2(t *testing.T) {
	requireChrome(t)
	before := chromeProcesses(t)

	// Neither a GPU nor the software renderer: the machine on which WebGL cannot work.
	options := append(chromeOptions(),
		chromedp.Flag("enable-unsafe-swiftshader", false),
		chromedp.Flag("enable-gpu", false),
		chromedp.Flag("disable-gpu", true),
		chromedp.Flag("disable-software-rasterizer", true),
		chromedp.Flag("disable-3d-apis", true),
	)
	_, err := render(t.Context(), bytes.NewReader(photo(t)), 16, options)
	if !errors.Is(err, ErrNoWebGL) {
		t.Fatalf("error = %v, want %v", err, ErrNoWebGL)
	}
	expectNoneLeft(t, before)
}

// The whole image arrives before the reader fails, so only the error tells it apart.
func TestRenderPhotoReadError(t *testing.T) {
	requireChrome(t)
	before := chromeProcesses(t)
	broken := errors.New("disk gone")

	_, err := Render(t.Context(), io.MultiReader(bytes.NewReader(photo(t)), iotest.ErrReader(broken)), 16)
	if !errors.Is(err, broken) {
		t.Fatalf("error = %v, want %v", err, broken)
	}
	expectNoneLeft(t, before)
}

// stalledPhoto never arrives. Its first read happens in the middle of a job.
type stalledPhoto struct {
	reading func()
	release <-chan struct{}
}

func (p stalledPhoto) Read([]byte) (int, error) {
	p.reading()
	<-p.release
	return 0, errors.New("released")
}

func TestRenderCancel(t *testing.T) {
	requireChrome(t)
	before := chromeProcesses(t)
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	release := make(chan struct{})
	defer close(release)
	running := make(chan int, 1)

	_, err := Render(ctx, stalledPhoto{release: release, reading: func() {
		running <- len(started(t, before))
		cancel()
	}}, 16)

	if !errors.Is(err, context.Canceled) {
		t.Fatalf("error = %v, want %v", err, context.Canceled)
	}
	// Proves that the process listing sees Chrome, so that an empty list means something.
	if count := <-running; count == 0 {
		t.Error("no Chrome process was found while a job was running")
	}
	expectNoneLeft(t, before)
}
