package server

import (
	"context"
	"io/fs"
	"os"
	"os/exec"
	"runtime"
	"testing"
	"time"

	"github.com/chromedp/chromedp"

	"github.com/patrikmichi/ascii-portraitator/internal/webui"
)

// The built app has to load and reach the API under the headers and checks of
// the server. PORTRAITATOR_REQUIRE_CHROME turns a skip into a failure.
func TestBuiltAppInChrome(t *testing.T) {
	unavailable := func(reason any) {
		if os.Getenv("PORTRAITATOR_REQUIRE_CHROME") != "" {
			t.Fatal(reason)
		}
		t.Skipf("not run: %v", reason)
	}
	if _, err := fs.Stat(webui.Files(), "index.html"); err != nil {
		unavailable("there is no web build")
	}
	s := start(t, Config{Files: webui.Files()})

	// Tests of the render host count the processes of chromedp's own temporary
	// profiles, so this Chrome gets a profile of its own.
	profile, err := os.MkdirTemp("", "server-test-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(profile) }) // Windows can hold the files a moment longer
	options := append(chromedp.DefaultExecAllocatorOptions[:],
		chromedp.UserDataDir(profile), chromedp.Flag("no-sandbox", false))
	if runtime.GOOS == "linux" {
		if path, err := exec.LookPath("google-chrome"); err == nil {
			options = append(options, chromedp.ExecPath(path))
		}
	}
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
	defer cancel()
	allocator, cancelAllocator := chromedp.NewExecAllocator(ctx, options...)
	defer cancelAllocator()
	browser, cancelBrowser := chromedp.NewContext(allocator)
	defer cancelBrowser()
	if err := chromedp.Do(browser); err != nil {
		unavailable(err)
	}
	defer func() { _ = chromedp.Cancel(browser) }()

	// The heading is drawn by the app's module script.
	if err := chromedp.Do(browser, chromedp.Navigate(s.LaunchURL()), chromedp.WaitVisible("#root h1")); err != nil {
		t.Fatal(err)
	}
	result, err := chromedp.Run(browser, chromedp.Evaluate[string](`(async () => {
		const token = document.querySelector('meta[name="portraitator-token"]').content
		const response = await fetch('/api/capabilities', { headers: { 'X-Portraitator-Token': token } })
		return [location.href === location.origin + '/', document.cookie === '', crossOriginIsolated, typeof SharedArrayBuffer, response.status, await response.text()].join(' ')
	})()`, chromedp.EvalAwaitPromise))
	if err != nil {
		t.Fatal(err)
	}
	const want = "true true true function 200 {\"fal\":false,\"models\":false}\n"
	if result != want {
		t.Errorf("in the page: %q, want %q", result, want)
	}
}
