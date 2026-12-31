package fal_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
)

const testKey = "test-id:very-secret-fal-key"

type call struct {
	method, path, authorization string
	header                      http.Header
	body                        []byte
}

// submit reports whether the call asked the queue to run a model.
func (c call) submit() bool { return c.method == http.MethodPost && c.path != fal.EstimatePath }

// fake is a fal.ai queue and file store. Its fields change one answer each.
type fake struct {
	*httptest.Server
	t *testing.T

	submitStatus int
	submitDelay  time.Duration
	cancelDelay  time.Duration
	// cancelAnswered counts cancellations that the client waited out.
	cancelAnswered atomic.Int32
	// urls replaces one of the addresses in the answer to a submit.
	urls         map[string]string
	states       []string
	statusCode   int
	resultStatus int
	resultDelay  time.Duration
	// forgets makes a result unavailable when its submit asked for no history.
	forgets bool
	// afterCancel replaces the states once a cancellation arrives, and
	// gone makes the status of the request disappear.
	afterCancel []string
	gone        bool
	wasCanceled atomic.Bool
	// flaky holds the failures of the next "submit", "status", "result" or
	// "file" calls: an HTTP status, or 0 to drop the connection.
	flaky map[string][]int
	// holdEstimate keeps a price estimate unanswered until its caller leaves.
	holdEstimate bool
	// estimate is the answer to a price estimate, and estimateStatus its status.
	estimate       string
	estimateStatus int
	// image is the result address. Empty means the fake's own file.
	image string
	file  http.HandlerFunc

	mu    sync.Mutex
	calls []call
}

func newFake(t *testing.T) *fake {
	f := &fake{t: t, states: []string{`{"status":"IN_QUEUE"}`, `{"status":"IN_PROGRESS"}`, `{"status":"COMPLETED"}`}}
	f.file = serve(pngOf(t, cutout(8, 8)))
	f.Server = httptest.NewTLSServer(http.HandlerFunc(f.handle))
	t.Cleanup(f.Close)
	return f
}

func (f *fake) client(key func() (string, error)) *fal.Client {
	if key == nil {
		key = func() (string, error) { return testKey, nil }
	}
	client := fal.New(key)
	fal.PointAt(client, f.URL, f.Client().Transport.(*http.Transport).TLSClientConfig, 20*time.Second)
	return client
}

func (f *fake) handle(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	f.mu.Lock()
	f.calls = append(f.calls, call{r.Method, r.URL.Path, r.Header.Get("Authorization"), r.Header.Clone(), body})
	f.mu.Unlock()
	// A real service might echo what it was sent, which must not reach the user.
	echo := "upstream says " + r.Header.Get("Authorization") + " " + string(body)

	kind := "result"
	switch {
	case r.URL.Path == fal.EstimatePath:
		kind = "estimate"
	case r.URL.Path == "/files/result":
		kind = "file"
	case r.Method == http.MethodPost:
		kind = "submit"
	case r.Method == http.MethodPut:
		kind = "cancel"
	case strings.HasSuffix(r.URL.Path, "/status"):
		kind = "status"
	}
	f.mu.Lock()
	failures := f.flaky[kind]
	if len(failures) > 0 {
		f.flaky[kind] = failures[1:]
	}
	f.mu.Unlock()
	if len(failures) > 0 {
		if failures[0] == 0 {
			panic(http.ErrAbortHandler)
		}
		w.WriteHeader(failures[0])
		io.WriteString(w, echo)
		return
	}

	switch {
	case r.URL.Path == "/files/result":
		f.file(w, r)
	case r.URL.Path == fal.EstimatePath:
		if f.holdEstimate {
			<-r.Context().Done()
			return
		}
		if f.estimateStatus != 0 {
			w.Header().Set("Location", f.urls["location"])
			w.WriteHeader(f.estimateStatus)
			io.WriteString(w, echo)
			return
		}
		io.WriteString(w, f.estimate)
	case r.Method == http.MethodPost:
		time.Sleep(f.submitDelay)
		if f.submitStatus != 0 {
			w.WriteHeader(f.submitStatus)
			io.WriteString(w, echo)
			return
		}
		request := f.URL + "/owner/app/requests/1"
		answer := map[string]string{"status_url": request + "/status", "response_url": request, "cancel_url": request + "/cancel"}
		for name, address := range f.urls {
			answer[name] = address
		}
		json.NewEncoder(w).Encode(answer)
	case r.Method == http.MethodPut:
		f.wasCanceled.Store(true)
		f.mu.Lock()
		if f.afterCancel != nil {
			f.states = f.afterCancel
		}
		f.mu.Unlock()
		select {
		case <-time.After(f.cancelDelay):
			f.cancelAnswered.Add(1)
		case <-r.Context().Done():
		}
		w.WriteHeader(http.StatusAccepted)
	case strings.HasSuffix(r.URL.Path, "/status"):
		if f.gone && f.wasCanceled.Load() {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		if f.statusCode != 0 {
			w.Header().Set("Location", f.urls["location"])
			w.WriteHeader(f.statusCode)
			io.WriteString(w, echo)
			return
		}
		f.mu.Lock()
		state := f.states[0]
		if len(f.states) > 1 {
			f.states = f.states[1:]
		}
		f.mu.Unlock()
		w.WriteHeader(http.StatusAccepted)
		io.WriteString(w, state)
	default:
		select {
		case <-time.After(f.resultDelay):
		case <-r.Context().Done():
		}
		if f.forgets && f.submitted().Get("X-Fal-Store-IO") == "0" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		if f.resultStatus != 0 {
			w.WriteHeader(f.resultStatus)
			io.WriteString(w, echo)
			return
		}
		address := f.image
		if address == "" {
			address = f.URL + "/files/result"
		}
		// Models that take a prompt answer with a list.
		if _, prompted := f.sent()["prompt"]; prompted {
			json.NewEncoder(w).Encode(map[string]any{"images": []any{map[string]string{"url": address}}})
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"image": map[string]string{"url": address}})
	}
}

func (f *fake) recorded() []call {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]call(nil), f.calls...)
}

// submitted is the headers of the latest submit.
func (f *fake) submitted() http.Header {
	calls := f.recorded()
	for i := len(calls) - 1; i >= 0; i-- {
		if calls[i].submit() {
			return calls[i].header
		}
	}
	return http.Header{}
}

// settle waits for the cancellations that follow an answer.
func settle(t *testing.T, client *fal.Client) {
	t.Helper()
	ctx, stop := context.WithTimeout(context.Background(), 30*time.Second)
	defer stop()
	if err := client.Wait(ctx); err != nil {
		t.Fatal(err)
	}
}

// cancelled reports whether the request was cancelled with the key.
func (f *fake) cancelled() bool {
	for _, c := range f.recorded() {
		if c.method == http.MethodPut && strings.HasSuffix(c.path, "/cancel") && c.authorization == "Key "+testKey {
			return true
		}
	}
	return false
}

// sent is the input of the submit.
func (f *fake) sent() map[string]any {
	f.t.Helper()
	for _, c := range f.recorded() {
		if c.submit() {
			var input map[string]any
			if err := json.Unmarshal(c.body, &input); err != nil {
				f.t.Fatal(err)
			}
			return input
		}
	}
	f.t.Fatal("nothing was submitted")
	return nil
}

func (f *fake) sentImage() ([]byte, image.Image) {
	f.t.Helper()
	uri, _ := f.sent()["image_url"].(string)
	_, encoded, ok := strings.Cut(uri, ";base64,")
	if !ok {
		f.t.Fatalf("image_url is not a data URI")
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		f.t.Fatal(err)
	}
	return data, decode(f.t, data)
}

func serve(data []byte) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) { w.Write(data) }
}

// cutout is transparent in its left half.
func cutout(width, height int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, width, height))
	for y := range height {
		for x := width / 2; x < width; x++ {
			img.SetNRGBA(x, y, color.NRGBA{200, 10, 10, 255})
		}
	}
	return img
}

func photo(width, height int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, width, height))
	for y := range height {
		for x := range width {
			c := color.NRGBA{0, 0, 255, 255}
			if x < width/2 {
				c = color.NRGBA{255, 0, 0, 255}
			}
			img.SetNRGBA(x, y, c)
		}
	}
	return img
}

func pngOf(t testing.TB, img image.Image) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, img); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

// jpegOf encodes img with an Exif orientation, or none for 0.
func jpegOf(t testing.TB, img image.Image, orientation byte) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := jpeg.Encode(&b, img, &jpeg.Options{Quality: 95}); err != nil {
		t.Fatal(err)
	}
	if orientation == 0 {
		return b.Bytes()
	}
	exif := []byte{0xFF, 0xE1, 0, 34, 'E', 'x', 'i', 'f', 0, 0,
		'M', 'M', 0, 42, 0, 0, 0, 8,
		0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0}
	return append(append([]byte{0xFF, 0xD8}, exif...), b.Bytes()[2:]...)
}

func decode(t testing.TB, data []byte) image.Image {
	t.Helper()
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	return img
}

func gray(t testing.TB, data []byte) *image.Gray {
	t.Helper()
	mask, ok := decode(t, data).(*image.Gray)
	if !ok {
		t.Fatalf("the mask is not grayscale")
	}
	return mask
}
