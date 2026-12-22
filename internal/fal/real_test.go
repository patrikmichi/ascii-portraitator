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

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
)

// TestRealModels sends a photo to fal.ai with a real key, which costs money, so
// it runs only when PORTRAITATOR_FAL_PHOTO names one:
//
//	FAL_KEY=… PORTRAITATOR_FAL_PHOTO=/abs/photo.jpg go test -v -count=1 -run TestRealModels ./internal/fal
//
// It writes each mask next to the photo. Each model is first asked to keep no
// history of the request, and is called again without that only if the result
// could then not be fetched, which costs another call.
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
	fetched := fal.FetchedResult(client)
	mask, err := client.Mask(ctx, request)
	if err == nil {
		logf("%s: WORKS with X-Fal-Store-IO: 0", request.Endpoint)
		return mask, nil
	}
	// A request that failed earlier says nothing about the header.
	if !fetched.Load() {
		return nil, err
	}
	logf("%s: the result could not be fetched with X-Fal-Store-IO: 0 (%v)", request.Endpoint, err)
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
	for name, test := range map[string]struct {
		change  func(*fake)
		submits int
		failed  bool
		said    string
	}{
		"header works":   {func(*fake) {}, 1, false, "WORKS with"},
		"result is lost": {func(f *fake) { f.forgets = true }, 2, false, "works only WITHOUT"},
		"broken result":  {func(f *fake) { f.resultStatus = 500 }, 2, true, "not the cause"},
		"rejected key":   {func(f *fake) { f.submitStatus = 401 }, 1, true, ""},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			test.change(f)
			var said strings.Builder
			logf := func(format string, args ...any) { fmt.Fprintf(&said, format+"\n", args...) }
			_, err := maskWithoutHistoryFirst(t.Context(), logf, func() *fal.Client { return f.client(nil) }, request(t))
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
