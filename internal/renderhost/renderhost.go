// Package renderhost draws portraits with the web app in an installed Chrome or
// Chromium.
package renderhost

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"github.com/chromedp/chromedp"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
	"github.com/patrikmichi/ascii-portraitator/internal/models"
	"github.com/patrikmichi/ascii-portraitator/internal/server"
	"github.com/patrikmichi/ascii-portraitator/internal/webui"
)

var (
	// ErrNoChrome means that no installed Chrome or Chromium was found.
	ErrNoChrome = errors.New("cannot start Chrome: install Google Chrome or Chromium")
	// ErrChromeStart means that Chrome was found and did not start.
	ErrChromeStart = errors.New("Chrome was found but did not start")
	// ErrNoWebGL means that Chrome started but cannot draw.
	ErrNoWebGL = errors.New("Chrome has no WebGL2: update Google Chrome or Chromium and do not turn off its 3D graphics")
	// ErrNoWebBuild means that the binary was built before the web app.
	ErrNoWebBuild = errors.New("this binary has no web app: build web/ first, then the binary")
	errClosed     = errors.New("the render host is closed")
)

const (
	closeTimeout = 10 * time.Second
	loadTimeout  = time.Minute

	// How long Chrome has to answer once it runs.
	startTimeout = 30 * time.Second

	// How often Chrome is started for one job, and how much longer each time
	// is waited before the next.
	startAttempts = 3
	startPause    = 200 * time.Millisecond
)

// Config is what jobs may use besides their photo.
type Config struct {
	Models *models.Folder
	// FalKey returns the fal.ai key. It is asked only while a job that names a
	// fal.ai model is drawn.
	FalKey func() (string, error)
}

// Result is a finished job.
type Result struct {
	Files []File
	// Renderer names the GPU, or the software renderer, that drew the images.
	Renderer string
	// Duration is the time the page took.
	Duration time.Duration
	// Notice tells what an output leaves out.
	Notice string
}

// File is one output of a job.
type File struct {
	Output
	Data []byte
}

// Output describes a file of a job.
type Output struct {
	// Name is the style, the look or "3x2-4k" for a grid.
	Name   string `json:"name"`
	Format Format `json:"format"`
	Style  string `json:"style"`
	// Width and Height are the pixels of a PNG or SVG.
	Width  int `json:"width"`
	Height int `json:"height"`
	// Columns is the number of characters in a line of text, Lines of lines.
	Columns int `json:"columns"`
	Lines   int `json:"lines"`
}

// Host keeps one Chrome running from its first job until Close, and draws one
// job at a time. It is safe for concurrent use.
type Host struct {
	config  Config
	options []chromedp.ExecAllocatorOption
	// startTimeout is how long a Chrome has to answer.
	startTimeout time.Duration

	// turn holds what follows while a job, or Close, works with it.
	turn   chan struct{}
	closed bool

	api     *server.Server
	stopAPI context.CancelFunc
	apiDone chan struct{}

	browser, tab           context.Context
	closeBrowser, closeTab context.CancelFunc
	falAllowed             atomic.Bool
}

// New returns a host. Nothing is started before the first job.
func New(config Config) *Host {
	return &Host{config: config, options: chromeOptions(), startTimeout: startTimeout, turn: make(chan struct{}, 1)}
}

// Render draws a job. After ctx is done it returns ctx.Err and the job stops.
func (h *Host) Render(ctx context.Context, job Job) (Result, error) {
	job, err := job.check()
	if err != nil {
		return Result{}, err
	}
	if err := h.lock(ctx); err != nil {
		return Result{}, err
	}
	defer h.unlock()
	if err := h.open(ctx); err != nil {
		return Result{}, err
	}

	listener, err := server.ListenFree()
	if err != nil {
		return Result{}, fmt.Errorf("listen on loopback: %w", err)
	}
	handler := newJobHandler(strings.TrimSuffix(h.api.URL(), "/"), job.Photo, job.Mask, job.Picture, job.Images)
	jobServer := &http.Server{Handler: handler, ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = jobServer.Serve(listener) }() // always returns an error after Close
	defer jobServer.Close()
	origin := "http://" + listener.Addr().String()

	request := struct {
		Job
		Photo   string            `json:"photo"`
		Mask    string            `json:"mask,omitempty"`
		Picture string            `json:"picture,omitempty"`
		Images  map[string]string `json:"images,omitempty"`
		Result  string            `json:"result"`
	}{Job: job, Photo: origin + handler.photoPath, Result: origin + handler.resultPath}
	if job.Mask != nil {
		request.Mask = origin + handler.maskPath
	}
	if job.Picture != nil {
		request.Picture = origin + handler.picturePath
	}
	if len(job.Images) > 0 {
		request.Images = map[string]string{}
		for name, path := range handler.imagePaths {
			request.Images[name] = origin + path
		}
	}
	encoded, err := json.Marshal(request)
	if err != nil {
		return Result{}, fmt.Errorf("the recipe or palette file is not JSON: %w", err)
	}

	h.falAllowed.Store(job.usesFal())
	defer h.falAllowed.Store(false)

	var report struct {
		Renderer     string   `json:"renderer"`
		Milliseconds int64    `json:"milliseconds"`
		Outputs      []Output `json:"outputs"`
		Notice       string   `json:"notice"`
		Refused      string   `json:"refused"`
	}
	if err := evaluate(ctx, h, "window.portraitator.run("+string(encoded)+")", &report); err != nil {
		return Result{}, err
	}
	if report.Refused != "" {
		return Result{}, &InvalidJobError{report.Refused}
	}
	result := Result{
		Renderer: report.Renderer,
		Duration: time.Duration(report.Milliseconds) * time.Millisecond,
		Notice:   report.Notice,
	}
	for _, output := range report.Outputs {
		data, ok := handler.take(output.Name + "." + string(output.Format))
		if !ok {
			return Result{}, errors.New("render in Chrome: the page did not send an output")
		}
		result.Files = append(result.Files, File{Output: output, Data: data})
	}
	return result, nil
}

// Describe returns the looks, styles, effects, palettes and fonts of the app.
func (h *Host) Describe(ctx context.Context) (json.RawMessage, error) {
	if err := h.lock(ctx); err != nil {
		return nil, err
	}
	defer h.unlock()
	if err := h.open(ctx); err != nil {
		return nil, err
	}
	var catalog json.RawMessage
	err := evaluate(ctx, h, "window.portraitator.describe()", &catalog)
	return catalog, err
}

// Close ends Chrome and the local server, and waits for the cancellations still
// on their way to fal.ai. The host cannot be used afterwards.
func (h *Host) Close() error {
	h.turn <- struct{}{}
	defer h.unlock()
	h.closed = true
	h.stopBrowser()
	if h.api != nil {
		h.stopAPI()
		<-h.apiDone
		h.api = nil
	}
	return nil
}

func (h *Host) lock(ctx context.Context) error {
	select {
	case h.turn <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	if h.closed {
		h.unlock()
		return errClosed
	}
	return nil
}

func (h *Host) unlock() { <-h.turn }

// open makes sure that a tab with the headless page is ready.
func (h *Host) open(ctx context.Context) error {
	if h.api == nil {
		if err := h.startAPI(); err != nil {
			return err
		}
	}
	// A Chrome that crashed or was closed since the last job is started again.
	if h.tab != nil && !answers(h.tab) {
		h.stopBrowser()
	}
	if h.browser == nil {
		if err := h.startBrowser(ctx); err != nil {
			return err
		}
	}
	if h.tab == nil {
		if err := h.openTab(ctx); err != nil {
			h.dropTab()
			if ctx.Err() != nil {
				return ctx.Err()
			}
			return err
		}
	}
	return nil
}

// pageFiles is the web build with the headless page where the server looks for
// the app.
type pageFiles struct{ fs.FS }

func (f pageFiles) Open(name string) (fs.File, error) {
	if name == "index.html" {
		name = "headless.html"
	}
	return f.FS.Open(name)
}

// startAPI serves the page together with the local API that its mask providers
// use, so that they behave as they do in the editor.
func (h *Host) startAPI() error {
	files := pageFiles{webui.Files()}
	if _, err := fs.Stat(files, "index.html"); err != nil {
		return ErrNoWebBuild
	}
	client := fal.New(func() (string, error) {
		if !h.falAllowed.Load() || h.config.FalKey == nil {
			return "", nil
		}
		return h.config.FalKey()
	})
	var api *server.Server
	// The default port belongs to the editor, so a free one is chosen here.
	for attempt := 1; api == nil; attempt++ {
		port, err := freePort()
		if err != nil {
			return err
		}
		api, err = server.Listen(server.Config{
			Files:  files,
			Models: h.config.Models,
			Fal:    client,
			Port:   port,
			Log:    slog.New(slog.DiscardHandler),
		})
		if err != nil && attempt == 3 {
			return err
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	h.api, h.stopAPI, h.apiDone = api, cancel, make(chan struct{})
	go func(done chan struct{}) {
		defer close(done)
		_ = api.Serve(ctx) // a server that stopped shows as a page that does not load
	}(h.apiDone)
	return nil
}

func freePort() (int, error) {
	listener, err := server.ListenFree()
	if err != nil {
		return 0, fmt.Errorf("listen on loopback: %w", err)
	}
	defer listener.Close()
	return listener.Addr().(*net.TCPAddr).Port, nil
}

// startBrowser starts Chrome. One that exits before it is ready, as happens now
// and then on a busy machine, is started again with a fresh profile.
func (h *Host) startBrowser(ctx context.Context) error {
	for attempt := 1; ; attempt++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		cmd, err := h.launch(ctx)
		switch {
		case ctx.Err() != nil:
			return ctx.Err()
		case err == nil:
			return nil
		}
		failure := startFailure(cmd, attempt, err)
		// Only one that ran and exited is worth another start. One that is still
		// running and does not answer was waited for long enough.
		if cmd == nil || cmd.Process == nil || attempt == startAttempts || errors.Is(err, chromedp.ErrStartTimeout) {
			return failure
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Duration(attempt) * startPause):
		}
	}
}

// launch runs one Chrome and keeps it when it is ready. The command tells how a
// Chrome that is not kept ended.
func (h *Host) launch(ctx context.Context) (cmd *exec.Cmd, err error) {
	output := &head{}
	options := append(slices.Clip(h.options),
		chromedp.ModifyCmdFunc(func(started *exec.Cmd) {
			cmd = started
			endWithParent(started)
		}),
		chromedp.CombinedOutput(output),
		chromedp.StartTimeout(h.startTimeout),
	)
	// The allocator does not follow ctx, because Chrome outlives the job.
	allocCtx, cancelAlloc := chromedp.NewExecAllocator(context.Background(), options...)
	ready := make(chan struct{})
	var exited atomic.Bool
	// The browser's options are applied once the process has started.
	browser, cancelBrowser := chromedp.NewContext(allocCtx, chromedp.WithBrowserOption(func(*chromedp.Browser) {
		contain(cmd.Process)
		// The limit of chromedp starts after this, so its kill is never before ours.
		go watchExit(cmd.Process, time.Now().Add(h.startTimeout), ready, func() {
			exited.Store(true)
			cancelAlloc()
		})
	}))
	stop := context.AfterFunc(ctx, cancelAlloc)
	err = chromedp.Do(browser)
	close(ready)
	stop()
	if err != nil || ctx.Err() != nil || exited.Load() {
		cancelBrowser()
		// This waits for the process.
		cancelAlloc()
		if exited.Load() {
			err = fmt.Errorf("it exited and left its pipe open, after printing:\n%s", output)
		}
		return cmd, err
	}
	h.browser = browser
	h.closeBrowser = func() {
		closeCtx, cancel := context.WithTimeout(browser, closeTimeout)
		defer cancel()
		// A failed close is followed by the kill in the cancels.
		_ = chromedp.Cancel(closeCtx)
		cancelBrowser()
		cancelAlloc()
	}
	return cmd, nil
}

// startFailure tells a Chrome that is not there from one that did not start.
func startFailure(cmd *exec.Cmd, attempts int, err error) error {
	switch {
	case cmd == nil:
		return fmt.Errorf("%w: %w", ErrChromeStart, err)
	case cmd.Process == nil && missing(cmd.Path):
		return fmt.Errorf("%w: %w", ErrNoChrome, err)
	case cmd.Process == nil:
		return fmt.Errorf("%w: %s could not be run: %w", ErrChromeStart, cmd.Path, err)
	}
	// The cancels have waited for the process, so its state is there.
	return fmt.Errorf("%w: %s, tried %d times, ended with %s: %w", ErrChromeStart, cmd.Path, attempts, cmd.ProcessState, err)
}

// openTab loads the page through a link that lets the tab use the local API. The
// link goes to Chrome over its control connection, not on a command line.
func (h *Host) openTab(ctx context.Context) error {
	tab, closeTab := chromedp.NewContext(h.browser)
	h.tab, h.closeTab = tab, closeTab
	stop := context.AfterFunc(ctx, closeTab)
	defer stop()
	// The first run ties the tab to its context, so it has no deadline.
	if err := chromedp.Do(tab); err != nil {
		return fmt.Errorf("open a tab in Chrome: %w", err)
	}
	loading, cancel := context.WithTimeout(tab, loadTimeout)
	defer cancel()
	if err := chromedp.Do(loading, chromedp.Navigate(h.api.LaunchURL())); err != nil {
		return fmt.Errorf("load the page in Chrome: %w", err)
	}
	// The link's page moves on to the headless page, whose script comes last.
	for {
		ready, err := chromedp.Run(loading, chromedp.Evaluate[bool]("!!window.portraitator"))
		if err == nil && ready {
			break
		}
		select {
		case <-loading.Done():
			return fmt.Errorf("load the page in Chrome: %w", errors.Join(loading.Err(), err))
		case <-time.After(20 * time.Millisecond):
		}
	}
	webgl, err := chromedp.Run(loading, chromedp.Evaluate[bool]("!!new OffscreenCanvas(1, 1).getContext('webgl2')"))
	if err != nil {
		return fmt.Errorf("load the page in Chrome: %w", err)
	}
	if !webgl {
		return ErrNoWebGL
	}
	return nil
}

func answers(tab context.Context) bool {
	ctx, cancel := context.WithTimeout(tab, closeTimeout)
	defer cancel()
	_, err := chromedp.Run(ctx, chromedp.Evaluate[int]("1"))
	return err == nil
}

// evaluate waits for the value of an expression in the page. A tab that did not
// finish is closed, which also stops what it was doing.
func evaluate[T any](ctx context.Context, h *Host, expression string, into *T) error {
	run, cancel := context.WithCancel(h.tab)
	defer cancel()
	stop := context.AfterFunc(ctx, cancel)
	defer stop()
	value, err := chromedp.Run(run, chromedp.Evaluate[T](expression, chromedp.EvalAwaitPromise))
	var exception *chromedp.ExceptionError
	switch {
	case ctx.Err() != nil:
		h.dropTab()
		return ctx.Err()
	case errors.As(err, &exception):
		return &PageError{exception}
	case err != nil:
		h.dropTab()
		return fmt.Errorf("render in Chrome: %w", err)
	}
	*into = value
	return nil
}

// PageError is a job that the page refused or could not draw.
type PageError struct {
	exception *chromedp.ExceptionError
}

// Error is the message of the exception, without its stack.
func (e *PageError) Error() string {
	message := e.exception.Text
	if thrown := e.exception.Exception; thrown != nil && thrown.Description != "" {
		message = thrown.Description
	}
	message, _, _ = strings.Cut(message, "\n    at ")
	if kind, rest, found := strings.Cut(message, ": "); found && strings.HasSuffix(kind, "Error") && !strings.Contains(kind, " ") {
		return rest
	}
	return message
}

func (e *PageError) Unwrap() error { return e.exception }

func (h *Host) dropTab() {
	if h.tab != nil {
		h.closeTab()
		h.tab = nil
	}
}

func (h *Host) stopBrowser() {
	h.dropTab()
	if h.browser != nil {
		h.closeBrowser()
		h.browser = nil
	}
}

func chromeOptions() []chromedp.ExecAllocatorOption {
	options := append(chromedp.DefaultExecAllocatorOptions[:],
		// Without a usable GPU, Chrome has no WebGL unless software drawing is allowed.
		chromedp.Flag("enable-unsafe-swiftshader", true),
		// chromedp turns the Chrome sandbox off for root. Keep it on.
		chromedp.Flag("no-sandbox", false),
		// The key stays with this program.
		chromedp.Env("FAL_KEY="),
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
	// The user's choice of Chrome goes before any that was found.
	if path := os.Getenv("PORTRAITATOR_CHROME"); path != "" {
		options = append(options, chromedp.ExecPath(path))
	}
	return options
}

// hasGPU reports whether there is a render device and a display to reach it by.
func hasGPU() bool {
	devices, err := filepath.Glob("/dev/dri/renderD*")
	return err == nil && len(devices) > 0 && (os.Getenv("DISPLAY") != "" || os.Getenv("WAYLAND_DISPLAY") != "")
}
