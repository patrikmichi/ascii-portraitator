package fal_test

import (
	"context"
	"encoding/base64"
	"errors"
	"maps"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
)

const testPrompt = "a secret wish for a red hat"

func prepared(t *testing.T, client *fal.Client, request fal.ImageRequest) *fal.Job {
	t.Helper()
	job, err := client.Prepare(t.Context(), request)
	if err != nil {
		t.Fatal(err)
	}
	return job
}

// Every listed model gets the input that fal.ai documents for it, without and
// with four pictures, as far as it takes them.
func TestGenerationInputs(t *testing.T) {
	sizes := map[string][3]string{
		"fal-ai/nano-banana-2":                    {"resolution", "1K", "2K"},
		"fal-ai/nano-banana-2/edit":               {"resolution", "1K", "2K"},
		"fal-ai/nano-banana-pro":                  {"resolution", "1K", "2K"},
		"fal-ai/nano-banana-pro/edit":             {"resolution", "1K", "2K"},
		"blackforestlabs/flux-3/text-to-image":    {"resolution", "1k", "2k"},
		"blackforestlabs/flux-3/edit-image":       {"resolution", "1k", "2k"},
		"bytedance/seedream/v5/pro/text-to-image": {"image_size", "auto_1K", "auto_2K"},
		"bytedance/seedream/v5/pro/edit":          {"image_size", "auto_1K", "auto_2K"},
	}
	if len(fal.Catalog()) != len(sizes) {
		t.Fatalf("%d models", len(fal.Catalog()))
	}
	for _, model := range fal.Catalog() {
		t.Run(model.Endpoint, func(t *testing.T) {
			f := newFake(t)
			var images [][]byte
			for range model.MaxImages {
				images = append(images, pngOf(t, photo(300, 300)))
			}
			client := f.client(nil)
			job := prepared(t, client, fal.ImageRequest{Endpoint: model.Endpoint, Prompt: " " + testPrompt + " ", Size: "2K", Images: images})
			picture, err := client.Generate(t.Context(), job, nil)
			if err != nil || picture.Type != "image/png" || decode(t, picture.Data).Bounds().Dx() != 8 {
				t.Fatalf("picture = %s, %v", picture.Type, err)
			}
			want := sizes[model.Endpoint]
			input := f.sent()
			keys := []string{"prompt", want[0]}
			if model.MaxImages > 0 {
				keys = append(keys, "image_urls")
				urls, _ := input["image_urls"].([]any)
				if len(urls) != 4 || !strings.HasPrefix(urls[3].(string), "data:image/jpeg;base64,") {
					t.Errorf("image_urls = %.60v", input["image_urls"])
				}
			}
			slices.Sort(keys)
			if got := slices.Sorted(maps.Keys(input)); !slices.Equal(got, keys) || input[want[0]] != want[2] || input["prompt"] != testPrompt {
				t.Errorf("sent %v: %v", got, input[want[0]])
			}
			submit := f.submitted()
			if submit.Get("X-Fal-Store-IO") != "0" || submit.Get("X-Fal-Object-Lifecycle-Preference") != `{"expiration_duration_seconds":3600}` {
				t.Errorf("headers = %v", submit)
			}
			// The first size is the one used when none is named.
			job = prepared(t, client, fal.ImageRequest{Endpoint: model.Endpoint, Prompt: testPrompt, Images: images[:model.MinImages]})
			if job.Size != "1K" || job.Images != model.MinImages {
				t.Errorf("job = %+v", job)
			}
		})
	}
}

func TestCustomGenerationEndpoints(t *testing.T) {
	for _, count := range []int{0, 2} {
		f := newFake(t)
		client := f.client(nil)
		images := [][]byte{jpegOf(t, photo(40, 20), 6), pngOf(t, photo(8, 8))}[:count]
		job := prepared(t, client, fal.ImageRequest{Endpoint: "someone/custom", Prompt: testPrompt, Size: "2K", Images: images})
		if _, err := client.Generate(t.Context(), job, nil); err != nil {
			t.Fatal(err)
		}
		input := f.sent()
		want := []string{"prompt"}
		if count > 0 {
			want = []string{"image_urls", "prompt"}
			// Turned upright as a browser shows it.
			_, encoded, _ := strings.Cut(input["image_urls"].([]any)[0].(string), ";base64,")
			data, err := base64.StdEncoding.DecodeString(encoded)
			if err != nil {
				t.Fatal(err)
			}
			if size := decode(t, data).Bounds().Size(); size.X != 20 || size.Y != 40 {
				t.Errorf("sent %v", size)
			}
		}
		if got := slices.Sorted(maps.Keys(input)); !slices.Equal(got, want) || job.Size != "" {
			t.Errorf("sent %v, size %q", got, job.Size)
		}
	}
}

func TestRefusedBeforeSending(t *testing.T) {
	f := newFake(t)
	client := f.client(nil)
	small := pngOf(t, photo(8, 8))
	for name, request := range map[string]fal.ImageRequest{
		"endpoint":             {Endpoint: "../secret", Prompt: testPrompt},
		"no prompt":            {Endpoint: "someone/custom", Prompt: "  "},
		"short prompt":         {Endpoint: "someone/custom", Prompt: "a"},
		"long prompt":          {Endpoint: "someone/custom", Prompt: strings.Repeat("a", 50_001)},
		"picture to generate":  {Endpoint: "fal-ai/nano-banana-2", Prompt: testPrompt, Images: [][]byte{small}},
		"edit without picture": {Endpoint: "fal-ai/nano-banana-2/edit", Prompt: testPrompt},
		"five pictures":        {Endpoint: "someone/custom", Prompt: testPrompt, Images: [][]byte{small, small, small, small, small}},
		"not a picture":        {Endpoint: "someone/custom", Prompt: testPrompt, Images: [][]byte{[]byte("no")}},
		"picture too small":    {Endpoint: "blackforestlabs/flux-3/edit-image", Prompt: testPrompt, Images: [][]byte{small}},
		"size":                 {Endpoint: "fal-ai/nano-banana-2", Prompt: testPrompt, Size: "4K"},
	} {
		var known *fal.Error
		if _, err := client.Prepare(t.Context(), request); !errors.As(err, &known) || known.Status != http.StatusBadRequest {
			t.Errorf("%s: %v", name, err)
		}
	}
	noKey := f.client(func() (string, error) { return "", nil })
	var known *fal.Error
	if _, err := noKey.Prepare(t.Context(), fal.ImageRequest{Endpoint: "someone/custom", Prompt: testPrompt}); !errors.As(err, &known) || known.Status != 401 {
		t.Errorf("no key: %v", err)
	}
	if len(f.recorded()) != 0 {
		t.Errorf("%d requests were sent", len(f.recorded()))
	}
}

func generate(t *testing.T, client *fal.Client, ctx context.Context, stop <-chan struct{}) (fal.Picture, error) {
	t.Helper()
	job := prepared(t, client, fal.ImageRequest{Endpoint: "fal-ai/nano-banana-2", Prompt: testPrompt})
	return client.Generate(ctx, job, stop)
}

func running(f *fake) { f.states = []string{`{"status":"IN_PROGRESS"}`} }

func TestGenerationFailures(t *testing.T) {
	other, reached := bystander(t)
	for name, test := range map[string]struct {
		change  func(*fake)
		timeout time.Duration
		status  int
		said    string
		cancels bool
	}{
		"refused at submit":  {change: func(f *fake) { f.submitStatus = 422 }, status: 502, said: "refused"},
		"refused in the run": {change: func(f *fake) { f.states = []string{`{"status":"COMPLETED","error_type":"content_policy_violation"}`} }, status: 502, said: "refused"},
		"refused result":     {change: func(f *fake) { f.resultStatus = 422 }, status: 502, said: "refused"},
		"rejected key":       {change: func(f *fake) { f.submitStatus = 401 }, status: 401, said: "rejected the key"},
		"time limit":         {change: running, timeout: 300 * time.Millisecond, status: 504, said: "did not finish", cancels: true},
		"oversized":          {change: func(f *fake) { f.image = "data:image/png;base64," + strings.Repeat("AAAA", 12<<20) }, status: 502, said: "large"},
		"private result":     {change: func(f *fake) { f.image = other.URL }, status: 502, said: "not public"},
		"not a picture":      {change: func(f *fake) { f.file = serve([]byte("junk")) }, status: 502, said: "not a readable image"},
		"other host":         {change: func(f *fake) { f.urls = map[string]string{"status_url": other.URL} }, status: 502, said: "outside its queue", cancels: true},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			test.change(f)
			client := f.client(nil)
			if test.timeout != 0 {
				fal.PointAt(client, f.URL, f.Client().Transport.(*http.Transport).TLSClientConfig, test.timeout)
			}
			_, err := generate(t, client, t.Context(), nil)
			var known *fal.Error
			if !errors.As(err, &known) || known.Status != test.status || !strings.Contains(known.Message, test.said) {
				t.Errorf("error = %v", err)
			}
			settle(t, client)
			if f.cancelled() != test.cancels {
				t.Errorf("cancelled = %v", f.cancelled())
			}
		})
	}
	if reached.Load() != 0 {
		t.Error("another host was asked")
	}
}

func TestGenerationCanceledBeforeItStarts(t *testing.T) {
	f := newFake(t)
	stop := make(chan struct{})
	close(stop)
	if _, err := generate(t, f.client(nil), t.Context(), stop); !errors.Is(err, fal.ErrStopped) {
		t.Errorf("error = %v", err)
	}
	if len(f.recorded()) != 0 {
		t.Errorf("%d requests were sent", len(f.recorded()))
	}
}

// waitFor blocks until the fake has had this many calls.
func waitFor(t *testing.T, f *fake, calls int) {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); len(f.recorded()) < calls; time.Sleep(time.Millisecond) {
		if time.Now().After(deadline) {
			t.Errorf("%d calls arrived", len(f.recorded()))
			return
		}
	}
}

func TestGenerationCanceledWhileRunning(t *testing.T) {
	completed := []string{`{"status":"IN_PROGRESS"}`, `{"status":"COMPLETED"}`}
	for name, test := range map[string]struct {
		change  func(*fake)
		timeout time.Duration
		kept    bool
	}{
		"taken from the queue":  {change: func(f *fake) { f.gone = true }},
		"stopped by the runner": {change: func(f *fake) { f.afterCancel = []string{`{"status":"COMPLETED","error":"cancelled"}`} }},
		"no result":             {change: func(f *fake) { f.afterCancel, f.resultStatus = completed, 400 }},
		"never confirmed":       {change: func(*fake) {}, timeout: 500 * time.Millisecond},
		"finished anyway":       {change: func(f *fake) { f.afterCancel = completed }, kept: true},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			running(f)
			test.change(f)
			client := f.client(nil)
			if test.timeout != 0 {
				fal.PointAt(client, f.URL, f.Client().Transport.(*http.Transport).TLSClientConfig, test.timeout)
			}
			stop := make(chan struct{})
			go func() {
				waitFor(t, f, 2)
				close(stop)
			}()
			picture, err := generate(t, client, t.Context(), stop)
			if test.kept && (err != nil || len(picture.Data) == 0) || !test.kept && !errors.Is(err, fal.ErrStopped) {
				t.Errorf("error = %v", err)
			}
			settle(t, client)
			if !f.cancelled() {
				t.Error("fal.ai was not asked to stop")
			}
		})
	}
}

func TestGenerationAbandoned(t *testing.T) {
	f := newFake(t)
	running(f)
	client := f.client(nil)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go func() {
		waitFor(t, f, 2)
		cancel()
	}()
	if _, err := generate(t, client, ctx, nil); !errors.Is(err, context.Canceled) {
		t.Errorf("error = %v", err)
	}
	settle(t, client)
	if !f.cancelled() {
		t.Error("the request was not cancelled at fal")
	}
}
