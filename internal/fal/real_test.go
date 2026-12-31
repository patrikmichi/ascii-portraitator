package fal_test

import (
	"context"
	"fmt"
	"image"
	"math"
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

// TestRealImageModels runs every listed image model once at 1K with a real key,
// which costs money, so it runs only when PORTRAITATOR_FAL_PHOTO names a photo:
//
//	FAL_KEY=… PORTRAITATOR_FAL_PHOTO=/abs/photo.jpg go test -v -count=1 -timeout 30m -run TestRealImageModels ./internal/fal
//
// The models that edit get the photo, the others a prompt alone. It prints the
// expected total first and writes each result next to the photo. A model is
// called again, at the same price, only if the queue answers that the result of
// a request without history is missing.
func TestRealImageModels(t *testing.T) {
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
	requests := realRequests(photo)
	total := 0.0
	for _, request := range requests {
		// Asking for a price costs nothing and sends neither prompt nor photo.
		price, err := client().Estimate(t.Context(), fal.EstimateRequest{Endpoint: request.Endpoint, Size: request.Size, Images: len(request.Images)})
		if err != nil || price.USD == nil {
			t.Fatalf("%s: no price, %v", request.Endpoint, err)
		}
		t.Logf("%s: about $%.4f (%s)", request.Endpoint, *price.USD, price.Source)
		total += *price.USD
	}
	t.Logf("expected total: about $%.2f, more for a model that has to be called twice", total)
	for _, request := range requests {
		t.Run(request.Endpoint, func(t *testing.T) {
			picture, err := pictureWithoutHistoryFirst(t.Context(), t.Logf, client, request)
			if err != nil {
				t.Fatal(err)
			}
			name := strings.TrimSuffix(path, filepath.Ext(path)) + "-" + strings.ReplaceAll(request.Endpoint, "/", "-") + "." + strings.TrimPrefix(picture.Type, "image/")
			if err := os.WriteFile(name, picture.Data, 0o600); err != nil {
				t.Fatal(err)
			}
			t.Log(name)
		})
	}
}

// realRequests is one generation for each listed model.
func realRequests(photo []byte) []fal.ImageRequest {
	var requests []fal.ImageRequest
	for _, model := range fal.Catalog() {
		request := fal.ImageRequest{Endpoint: model.Endpoint, Size: model.Sizes[0].Size, Prompt: "A studio portrait of a person wearing a red hat, soft light"}
		if model.MaxImages > 0 {
			request.Prompt, request.Images = "Give the person a red hat and keep the face unchanged", [][]byte{photo}
		}
		requests = append(requests, request)
	}
	return requests
}

// pictureWithoutHistoryFirst is maskWithoutHistoryFirst for a generation.
func pictureWithoutHistoryFirst(ctx context.Context, logf func(string, ...any), newClient func() *fal.Client, request fal.ImageRequest) (fal.Picture, error) {
	run := func(history bool) (fal.Picture, bool, error) {
		client := newClient()
		missing := fal.MissingResult(client)
		// The test must not end before a cancellation is sent.
		defer func() { _ = client.Wait(context.WithoutCancel(ctx)) }()
		job, err := client.Prepare(ctx, request)
		if err != nil {
			return fal.Picture{}, false, err
		}
		if history {
			fal.KeepHistory(job)
		}
		picture, err := client.Generate(ctx, job, nil)
		return picture, missing.Load(), err
	}
	picture, missing, err := run(false)
	if err == nil {
		logf("%s: WORKS with X-Fal-Store-IO: 0", request.Endpoint)
		return picture, nil
	}
	if !missing {
		logf("%s: failed with X-Fal-Store-IO: 0 (%v), which says nothing about the header", request.Endpoint, err)
		return fal.Picture{}, err
	}
	logf("%s: the queue has no result with X-Fal-Store-IO: 0 (%v)", request.Endpoint, err)
	logf("%s: trying once more without it, which costs another call", request.Endpoint)
	picture, _, err = run(true)
	if err != nil {
		logf("%s: fails WITHOUT the header too, so the header is not the cause", request.Endpoint)
		return fal.Picture{}, err
	}
	logf("%s: works only WITHOUT X-Fal-Store-IO: 0", request.Endpoint)
	return picture, nil
}

func TestImageHistoryProbe(t *testing.T) {
	for name, test := range map[string]struct {
		change  func(*fake)
		submits int
		failed  bool
		said    string
	}{
		"header works":      {change: func(*fake) {}, submits: 1, said: "WORKS with"},
		"result is missing": {change: func(f *fake) { f.forgets = true }, submits: 2, said: "works only WITHOUT"},
		"missing both ways": {change: func(f *fake) { f.resultStatus = 404 }, submits: 2, failed: true, said: "not the cause"},
		"rejected key":      {change: func(f *fake) { f.submitStatus = 401 }, submits: 1, failed: true, said: "says nothing about the header"},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			test.change(f)
			var said strings.Builder
			logf := func(format string, args ...any) { fmt.Fprintf(&said, format+"\n", args...) }
			newClient := func() *fal.Client { return f.client(nil) }
			_, err := pictureWithoutHistoryFirst(t.Context(), logf, newClient, fal.ImageRequest{Endpoint: "fal-ai/nano-banana-2", Prompt: testPrompt})
			if submits(f) != test.submits || (err != nil) != test.failed || !strings.Contains(said.String(), test.said) {
				t.Errorf("%d submits, error %v, said %q", submits(f), err, said.String())
			}
		})
	}
}

// The real test calls each listed model once, at the price that the catalog says.
func TestRealRequests(t *testing.T) {
	requests := realRequests(pngOf(t, photo(300, 300)))
	client := fal.New(nil)
	total := 0.0
	for i, model := range fal.Catalog() {
		request := requests[i]
		price, err := client.Estimate(t.Context(), fal.EstimateRequest{Endpoint: request.Endpoint, Size: request.Size, Images: len(request.Images)})
		if err != nil || request.Endpoint != model.Endpoint || request.Size != "1K" || len(request.Images) != min(model.MaxImages, 1) {
			t.Fatalf("%s: %s, %d pictures, %v", model.Endpoint, request.Size, len(request.Images), err)
		}
		total += *price.USD
	}
	if len(requests) != len(fal.Catalog()) || math.Abs(total-0.691) > 1e-9 {
		t.Errorf("%d requests for $%v", len(requests), total)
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
