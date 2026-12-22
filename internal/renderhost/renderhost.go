// Package renderhost renders images in an installed Chrome or Chromium.
package renderhost

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"

	"github.com/chromedp/chromedp"

	"github.com/patrikmichi/ascii-portraitator/internal/webui"
)

var (
	// ErrNoChrome means that no installed Chrome or Chromium could be started.
	ErrNoChrome = errors.New("cannot start Chrome: install Google Chrome or Chromium")
	// ErrNoWebGL means that Chrome started but cannot draw.
	ErrNoWebGL = errors.New("Chrome has no WebGL2: update Google Chrome or Chromium and do not turn off its 3D graphics")
	// ErrNoWebBuild means that the binary was built before the web app.
	ErrNoWebBuild = errors.New("this binary has no web app: build web/ first, then the binary")
)

const closeTimeout = 10 * time.Second

// Result is a finished render.
type Result struct {
	PNG []byte
	// Renderer names the GPU, or the software renderer, that drew the image.
	Renderer string
	// Duration is the time the page took to draw and encode the image.
	Duration time.Duration
}

// Render draws a size x size test pattern around the photo. Chrome runs with a
// temporary profile and has exited when Render returns, also after an error or
// after ctx is done.
func Render(ctx context.Context, photo io.Reader, size int) (Result, error) {
	return render(ctx, photo, size, chromeOptions())
}

func render(ctx context.Context, photo io.Reader, size int, options []chromedp.ExecAllocatorOption) (Result, error) {
	files := webui.Files()
	if _, err := fs.Stat(files, "headless.html"); err != nil {
		return Result{}, ErrNoWebBuild
	}

	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return Result{}, fmt.Errorf("listen on loopback: %w", err)
	}
	handler := newJobHandler(files, photo)
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = server.Serve(listener) }() // always returns an error after Close
	defer server.Close()
	origin := "http://" + listener.Addr().String()

	// The allocator does not follow ctx, so that a canceled job still lets
	// Chrome close its child processes itself instead of being killed.
	allocCtx, cancelAlloc := chromedp.NewExecAllocator(context.WithoutCancel(ctx), options...)
	defer cancelAlloc()
	browserCtx, cancelBrowser := chromedp.NewContext(allocCtx)
	defer cancelBrowser()

	stopStart := context.AfterFunc(ctx, cancelAlloc)
	err = chromedp.Do(browserCtx)
	stopStart()
	if err != nil {
		if ctx.Err() != nil {
			return Result{}, ctx.Err()
		}
		return Result{}, fmt.Errorf("%w: %w", ErrNoChrome, err)
	}
	defer func() {
		closeCtx, cancel := context.WithTimeout(browserCtx, closeTimeout)
		defer cancel()
		// A failed close is followed by the kill in the deferred cancels.
		_ = chromedp.Cancel(closeCtx)
	}()

	jobCtx, cancelJob := context.WithCancel(browserCtx)
	defer cancelJob()
	defer context.AfterFunc(ctx, cancelJob)()

	job, err := json.Marshal(map[string]any{
		"photo":  origin + handler.photoPath,
		"result": origin + handler.resultPath,
		"size":   size,
	})
	if err != nil {
		return Result{}, err
	}
	type report struct {
		Renderer     string `json:"renderer"`
		Milliseconds int64  `json:"milliseconds"`
	}
	var drawn report
	err = chromedp.Do(jobCtx, chromedp.Navigate(origin+"/headless.html"))
	if err == nil {
		var webgl bool
		webgl, err = chromedp.Run(jobCtx, chromedp.Evaluate[bool]("!!new OffscreenCanvas(1, 1).getContext('webgl2')"))
		if err == nil && !webgl {
			return Result{}, ErrNoWebGL
		}
	}
	if err == nil {
		drawn, err = chromedp.Run(jobCtx,
			chromedp.Evaluate[report]("window.portraitator.run("+string(job)+")", chromedp.EvalAwaitPromise))
	}
	if ctx.Err() != nil {
		return Result{}, ctx.Err()
	}
	// The reader's error explains a failed job, and a job that drew what had arrived.
	select {
	case readErr := <-handler.photoFailed:
		return Result{}, fmt.Errorf("read the photo: %w", readErr)
	default:
	}
	if err != nil {
		return Result{}, fmt.Errorf("render in Chrome: %w", err)
	}

	select {
	case png := <-handler.result:
		return Result{PNG: png, Renderer: drawn.Renderer, Duration: time.Duration(drawn.Milliseconds) * time.Millisecond}, nil
	default:
		return Result{}, errors.New("render in Chrome: the page sent no image")
	}
}

func chromeOptions() []chromedp.ExecAllocatorOption {
	options := append(chromedp.DefaultExecAllocatorOptions[:],
		// Without a usable GPU, Chrome has no WebGL unless software drawing is allowed.
		chromedp.Flag("enable-unsafe-swiftshader", true),
		// chromedp turns the Chrome sandbox off for root. Keep it on.
		chromedp.Flag("no-sandbox", false),
	)
	// Linux systems can have both, and a packaged Chrome comes with the system
	// rules its sandbox needs, which an unpacked Chromium does not.
	if runtime.GOOS == "linux" {
		if path, err := exec.LookPath("google-chrome"); err == nil {
			options = append(options, chromedp.ExecPath(path))
		}
		// Headless Chrome on Linux has to be asked to use the GPU. Asking on a
		// machine without one makes the GPU process exit after it started, and
		// WebGL contexts are lost with it.
		if hasGPU() {
			options = append(options, chromedp.Flag("enable-gpu", true))
		}
	}
	return options
}

// hasGPU reports whether there is a render device and a display to reach it by.
func hasGPU() bool {
	devices, err := filepath.Glob("/dev/dri/renderD*")
	return err == nil && len(devices) > 0 && (os.Getenv("DISPLAY") != "" || os.Getenv("WAYLAND_DISPLAY") != "")
}
