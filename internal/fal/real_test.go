package fal_test

import (
	"context"
	"fmt"
	"image"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
)

// TestRealModels sends a photo to fal.ai with a real key, which costs money, so
// it runs only when PORTRAITATOR_FAL_PHOTO names one:
//
//	FAL_KEY=… PORTRAITATOR_FAL_PHOTO=/abs/photo.jpg go test -v -count=1 -run TestRealModels ./internal/fal
//
// It writes each mask next to the photo. Each model is first asked to keep no
// history of the request, and is called again without that only if the queue then
// answers that the result is missing, which costs another call.
func TestRealModels(t *testing.T) {
	path := os.Getenv("PORTRAITATOR_FAL_PHOTO")
	if path == "" {
		t.Skip("set PORTRAITATOR_FAL_PHOTO and FAL_KEY to use fal.ai")
	}
	photo, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	client := func() *fal.Client {
		return fal.New(func() (string, error) { return os.Getenv("FAL_KEY"), nil })
	}
	for _, endpoint := range []string{"fal-ai/birefnet/v2", "fal-ai/bria/background/remove", "fal-ai/imageutils/rembg"} {
		t.Run(endpoint, func(t *testing.T) {
			data, err := maskWithoutHistoryFirst(t.Context(), t.Logf, client, fal.Request{Image: photo, Endpoint: endpoint})
			if err != nil {
				t.Fatal(err)
			}
			name := strings.TrimSuffix(path, filepath.Ext(path)) + "-mask-" + strings.ReplaceAll(endpoint, "/", "-") + ".png"
			if err := os.WriteFile(name, data, 0o600); err != nil {
				t.Fatal(err)
			}
			mask := decode(t, data).(*image.Gray)
			var background, subject int
			for _, value := range mask.Pix {
				if value < 32 {
					background++
				} else if value > 224 {
					subject++
				}
			}
			share := func(n int) float64 { return 100 * float64(n) / float64(len(mask.Pix)) }
			t.Logf("%s: %.0f%% subject, %.0f%% background", name, share(subject), share(background))
			if share(subject) < 1 || share(background) < 1 {
				t.Error("the mask does not separate a subject from a background: look at it")
			}
		})
	}
}

// maskWithoutHistoryFirst finds out whether a result can be had with
// X-Fal-Store-IO: 0, and says which way worked.
func maskWithoutHistoryFirst(ctx context.Context, logf func(string, ...any), newClient func() *fal.Client, request fal.Request) ([]byte, error) {
	client := newClient()
	fal.WithoutHistory(client)
	missing := fal.MissingResult(client)
	mask, err := client.Mask(ctx, request)
	if err == nil {
		logf("%s: WORKS with X-Fal-Store-IO: 0", request.Endpoint)
		return mask, nil
	}
	if !missing.Load() {
		logf("%s: failed with X-Fal-Store-IO: 0 (%v), which says nothing about the header", request.Endpoint, err)
		return nil, err
	}
	logf("%s: the queue has no result with X-Fal-Store-IO: 0 (%v)", request.Endpoint, err)
	logf("%s: trying once more without it, which costs another call", request.Endpoint)
	mask, err = newClient().Mask(ctx, request)
	if err != nil {
		logf("%s: fails WITHOUT the header too, so the header is not the cause", request.Endpoint)
		return nil, err
	}
	logf("%s: works only WITHOUT X-Fal-Store-IO: 0", request.Endpoint)
	return mask, nil
}

func TestHistoryProbe(t *testing.T) {
	const notRetried = "says nothing about the header"
	for name, test := range map[string]struct {
		change  func(*fake)
		timeout time.Duration
		submits int
		failed  bool
		said    string
	}{
		"header works":      {change: func(*fake) {}, submits: 1, said: "WORKS with"},
		"result is missing": {change: func(f *fake) { f.forgets = true }, submits: 2, said: "works only WITHOUT"},
		"missing both ways": {change: func(f *fake) { f.resultStatus = 404 }, submits: 2, failed: true, said: "not the cause"},
		"queue fails":       {change: func(f *fake) { f.resultStatus = 500 }, submits: 1, failed: true, said: notRetried},
		"download fails": {change: func(f *fake) {
			f.file = func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNotFound) }
		}, submits: 1, failed: true, said: notRetried},
		"result is no image": {change: func(f *fake) { f.file = serve([]byte("junk")) }, submits: 1, failed: true, said: notRetried},
		"result is too slow": {change: func(f *fake) { f.resultDelay = 2 * time.Second }, timeout: time.Second, submits: 1, failed: true, said: notRetried},
		"rejected key":       {change: func(f *fake) { f.submitStatus = 401 }, submits: 1, failed: true, said: notRetried},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			test.change(f)
			newClient := func() *fal.Client {
				client := f.client(nil)
				if test.timeout != 0 {
					fal.PointAt(client, f.URL, f.Client().Transport.(*http.Transport).TLSClientConfig, test.timeout)
				}
				return client
			}
			var said strings.Builder
			logf := func(format string, args ...any) { fmt.Fprintf(&said, format+"\n", args...) }
			_, err := maskWithoutHistoryFirst(t.Context(), logf, newClient, request(t))
			submits := 0
			for _, c := range f.recorded() {
				if c.method == http.MethodPost {
					submits++
				}
			}
			if submits != test.submits || (err != nil) != test.failed || !strings.Contains(said.String(), test.said) {
				t.Errorf("%d submits, error %v, said %q", submits, err, said.String())
			}
			if (submits == 2) != strings.Contains(said.String(), "costs another call") {
				t.Errorf("said %q", said.String())
			}
		})
	}
}
