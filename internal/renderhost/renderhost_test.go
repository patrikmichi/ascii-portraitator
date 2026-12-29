package renderhost

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/chromedp/chromedp"
)

// profiles names the folder that the temporary profiles of this package's Chrome
// are made in, which tells its processes from those of tests running beside it.
var profiles string

func TestMain(m *testing.M) {
	// Started as Chrome, not as the tests.
	if kind := os.Getenv(standInKind); kind != "" && len(os.Args) > 1 && strings.HasPrefix(os.Args[1], "--") {
		standIn(kind)
	}
	dir, err := os.MkdirTemp("", "rh-")
	if err != nil {
		panic(err)
	}
	profiles = filepath.Base(dir)
	for _, name := range []string{"TMPDIR", "TMP", "TEMP"} {
		if err := os.Setenv(name, dir); err != nil {
			panic(err)
		}
	}
	code := m.Run()
	_ = os.RemoveAll(dir) // Windows can hold the files a moment longer
	os.Exit(code)
}

var quadrants = [2][2]color.NRGBA{
	{{0, 255, 255, 255}, {255, 0, 255, 255}},
	{{255, 255, 0, 255}, {96, 128, 160, 255}},
}

// photo is a square with a color of its own in every quarter.
func photo(t *testing.T) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 64, 64))
	for y := range 64 {
		for x := range 64 {
			img.SetNRGBA(x, y, quadrants[y/32][x/32])
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// flatJob draws the photo as blocks in its own colors, so that what comes out
// can be told exactly.
func flatJob(t *testing.T, size int) Job {
	t.Helper()
	return Job{
		Photo: photo(t),
		Size:  size,
		Matte: "keep", Aspect: "original",
		Recipe: json.RawMessage(`{"version": 1, "style": {"id": "full-block", "params": {"columns": 24}},
			"color": {"mode": "photo"}, "adjust": {"auto": false}, "faceDetail": 0}`),
	}
}

func newHost(t *testing.T) *Host {
	t.Helper()
	host := New(Config{})
	t.Cleanup(func() {
		if err := host.Close(); err != nil {
			t.Error(err)
		}
	})
	return host
}

// requireChrome skips when this machine cannot render, unless
// PORTRAITATOR_REQUIRE_CHROME says that it must, as CI does.
func requireChrome(t *testing.T) {
	t.Helper()
	_, err := newHost(t).Describe(t.Context())
	switch {
	case err == nil:
	case os.Getenv("PORTRAITATOR_REQUIRE_CHROME") == "" && (errors.Is(err, ErrNoChrome) || errors.Is(err, ErrChromeStart) || errors.Is(err, ErrNoWebBuild)):
		t.Skipf("not run: %v", err)
	default:
		t.Fatal(err)
	}
}

// chromeProcesses returns the processes that use a temporary profile made for
// this package, by process ID. Chrome names the profile to each of its children.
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
		if pid, cmdline, ok := strings.Cut(strings.TrimSpace(line), " "); ok && strings.Contains(cmdline, profiles) {
			processes[pid] = cmdline
		}
	}
	return processes
}

func started(t *testing.T, before map[string]string) map[string]string {
	t.Helper()
	found := chromeProcesses(t)
	for pid := range before {
		delete(found, pid)
	}
	return found
}

// browsers returns the main processes of Chrome among those started since
// before: those that are controlled, and do not say what else they are with
// --type.
func browsers(t *testing.T, before map[string]string) []string {
	t.Helper()
	var pids []string
	for pid, cmdline := range started(t, before) {
		if strings.Contains(cmdline, "--remote-debugging-") && !strings.Contains(cmdline, "--type=") {
			pids = append(pids, pid)
		}
	}
	slices.Sort(pids)
	return pids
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
			tellLeft(t, left)
			time.Sleep(20 * time.Second)
			later := started(t, before)
			t.Logf("PROBE 20s later: %d left", len(later))
			tellLeft(t, later)
			t.Fatalf("Chrome processes still running: %v", left)
		}
		time.Sleep(100 * time.Millisecond)
	}
}

// checkPixels compares every pixel away from the middle lines, where the blocks
// blend the colors of two quarters.
func checkPixels(t *testing.T, data []byte, size int) {
	t.Helper()
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	if got := img.Bounds().Size(); got != image.Pt(size, size) {
		t.Fatalf("size = %v, want %d", got, size)
	}
	near := func(position int) bool { return max(position-size/2, size/2-position) < size/8 }
	wrong := 0
	for y := range size {
		for x := range size {
			if near(x) || near(y) {
				continue
			}
			got := color.NRGBAModel.Convert(img.At(x, y)).(color.NRGBA)
			want := quadrants[y*2/size][x*2/size]
			close := func(a, b uint8) bool { return max(a, b)-min(a, b) <= 2 }
			if !close(got.R, want.R) || !close(got.G, want.G) || !close(got.B, want.B) || got.A != 255 {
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

func checkRender(t *testing.T, size int) {
	t.Helper()
	requireChrome(t)
	before := chromeProcesses(t)
	host := newHost(t)

	start := time.Now()
	result, err := host.Render(t.Context(), flatJob(t, size))
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("%dpx render: %v in the page, %v with Chrome start, drawn by %s",
		size, result.Duration, time.Since(start).Round(time.Millisecond), result.Renderer)
	if len(result.Files) != 1 || result.Files[0].Name != "full-block" || result.Files[0].Width != size {
		t.Fatalf("files = %+v", result.Files[0].Output)
	}
	checkPixels(t, result.Files[0].Data, size)
	if err := host.Close(); err != nil {
		t.Fatal(err)
	}
	expectNoneLeft(t, before)
}

func TestRender4096(t *testing.T) { checkRender(t, 4096) }

// The largest export size.
func TestRender8192(t *testing.T) { checkRender(t, 8192) }

func TestOneChromeForAllJobs(t *testing.T) {
	requireChrome(t)
	before := chromeProcesses(t)
	host := newHost(t)

	var first []string
	for i := range 3 {
		// A job that fails in the page leaves Chrome to the next one.
		job := flatJob(t, 200)
		if i == 1 {
			job.Photo = []byte("not an image")
		}
		_, err := host.Render(t.Context(), job)
		var refused *PageError
		if i == 1 && !errors.As(err, &refused) || i != 1 && err != nil {
			t.Fatalf("job %d: %v", i, err)
		}
		pids := browsers(t, before)
		if len(pids) != 1 || first != nil && !slices.Equal(pids, first) {
			t.Fatalf("after job %d, Chrome processes %v, at first %v", i, pids, first)
		}
		first = pids
	}
	if err := host.Close(); err != nil {
		t.Fatal(err)
	}
	expectNoneLeft(t, before)
	if _, err := host.Render(t.Context(), flatJob(t, 200)); !errors.Is(err, errClosed) {
		t.Errorf("a closed host: %v", err)
	}
}

// A server that runs for hours outlives a Chrome that crashes.
func TestChromeIsStartedAgain(t *testing.T) {
	requireChrome(t)
	before := chromeProcesses(t)
	host := newHost(t)
	if _, err := host.Render(t.Context(), flatJob(t, 200)); err != nil {
		t.Fatal(err)
	}
	pids := browsers(t, before)
	if len(pids) != 1 {
		t.Fatalf("Chrome processes: %v", pids)
	}
	pid, err := strconv.Atoi(pids[0])
	if err != nil {
		t.Fatal(err)
	}
	process, err := os.FindProcess(pid)
	if err != nil {
		t.Fatal(err)
	}
	if err := process.Kill(); err != nil {
		t.Fatal(err)
	}
	// The job that finds Chrome gone may fail; the one after it may not.
	_, _ = host.Render(t.Context(), flatJob(t, 200))
	result, err := host.Render(t.Context(), flatJob(t, 200))
	if err != nil {
		t.Fatal(err)
	}
	checkPixels(t, result.Files[0].Data, 200)
}

func TestRenderCancel(t *testing.T) {
	requireChrome(t)
	before := chromeProcesses(t)
	host := newHost(t)
	if _, err := host.Render(t.Context(), flatJob(t, 200)); err != nil {
		t.Fatal(err)
	}

	// Every style at a large size takes far longer than the wait for the cancel.
	long := flatJob(t, 4096)
	long.Recipe, long.Style = nil, "all"
	ctx, cancel := context.WithCancel(t.Context())
	time.AfterFunc(2*time.Second, cancel)
	start := time.Now()
	_, err := host.Render(ctx, long)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("error = %v, want %v", err, context.Canceled)
	}
	if took := time.Since(start); took > 20*time.Second {
		t.Errorf("the canceled job took %v", took)
	}
	if _, err := host.Render(t.Context(), flatJob(t, 200)); err != nil {
		t.Fatalf("the job after a canceled one: %v", err)
	}

	// A job canceled before Chrome is up starts nothing that stays.
	if err := host.Close(); err != nil {
		t.Fatal(err)
	}
	done, stop := context.WithCancel(t.Context())
	stop()
	if _, err := newHost(t).Render(done, flatJob(t, 200)); !errors.Is(err, context.Canceled) {
		t.Fatalf("error = %v, want %v", err, context.Canceled)
	}
	expectNoneLeft(t, before)
}

func TestNoChrome(t *testing.T) {
	requireChrome(t)
	t.Setenv("PORTRAITATOR_CHROME", filepath.Join(t.TempDir(), "no-chrome"))
	before := chromeProcesses(t)
	_, err := newHost(t).Render(t.Context(), flatJob(t, 200))
	if !errors.Is(err, ErrNoChrome) {
		t.Fatalf("error = %v, want %v", err, ErrNoChrome)
	}
	expectNoneLeft(t, before)
}

func TestRenderWithoutWebGL2(t *testing.T) {
	requireChrome(t)
	before := chromeProcesses(t)
	host := newHost(t)
	// Neither a GPU nor the software renderer: the machine on which WebGL cannot work.
	host.options = append(host.options,
		chromedp.Flag("enable-unsafe-swiftshader", false),
		chromedp.Flag("enable-gpu", false),
		chromedp.Flag("disable-gpu", true),
		chromedp.Flag("disable-software-rasterizer", true),
		chromedp.Flag("disable-3d-apis", true),
	)
	_, err := host.Render(t.Context(), flatJob(t, 200))
	if !errors.Is(err, ErrNoWebGL) {
		t.Fatalf("error = %v, want %v", err, ErrNoWebGL)
	}
	if err := host.Close(); err != nil {
		t.Fatal(err)
	}
	expectNoneLeft(t, before)
}

func TestChromeHasNoKey(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("the environment of another process can only be read on Linux")
	}
	requireChrome(t)
	t.Setenv("FAL_KEY", "secret-that-stays")
	before := chromeProcesses(t)
	host := newHost(t)
	if _, err := host.Describe(t.Context()); err != nil {
		t.Fatal(err)
	}
	pids := browsers(t, before)
	if len(pids) != 1 {
		t.Fatalf("Chrome processes: %v", pids)
	}
	environment, err := os.ReadFile("/proc/" + pids[0] + "/environ")
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(environment, []byte("secret-that-stays")) {
		t.Error("Chrome was given the key")
	}
}
