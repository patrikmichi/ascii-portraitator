package server

import (
	"context"
	"io/fs"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/chromedp/cdproto/cdp"
	"github.com/chromedp/cdproto/page"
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

	// The link's page moves on to the app, whose heading its module script draws.
	if err := chromedp.Do(browser, chromedp.Navigate(s.LaunchURL()), chromedp.WaitVisible("#root h1")); err != nil {
		t.Fatal(err)
	}
	const inPage = `(async () => {
		const token = sessionStorage.getItem('portraitator-token')
		const response = await fetch('/api/capabilities', { headers: { 'X-Portraitator-Token': token } })
		return [location.href === location.origin + '/', document.cookie === '', token, crossOriginIsolated, typeof SharedArrayBuffer, response.status, await response.text()].join(' ')
	})()`
	want := "true true " + s.token + " true function 200 {\"fal\":false,\"models\":false}\n"
	check := func(when string) {
		t.Helper()
		result, err := chromedp.Run(browser, chromedp.Evaluate[string](inPage, chromedp.EvalAwaitPromise))
		if err != nil {
			t.Fatal(err)
		}
		if result != want {
			t.Errorf("%s: %q, want %q", when, result, want)
		}
	}
	check("from the link")
	// Going back must not lead to the code.
	history, err := chromedp.Run(browser, func(ctx context.Context, _ *chromedp.Target) (page.GetNavigationHistoryResult, error) {
		return chromedp.Call(ctx, page.GetNavigationHistory, cdp.Empty{})
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range history.Entries {
		if strings.Contains(entry.URL, "code=") {
			t.Errorf("the history has %s", entry.URL)
		}
	}
	if err := chromedp.Do(browser, chromedp.Reload(), chromedp.WaitVisible("#root h1")); err != nil {
		t.Fatal(err)
	}
	check("after a reload")
}
