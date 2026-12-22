package fal_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"image"
	"image/color"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"strings"
	"sync/atomic"
	"testing"
	"testing/fstest"
	"time"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
	"github.com/patrikmichi/ascii-portraitator/internal/server"
)

func request(t *testing.T) fal.Request {
	return fal.Request{Image: pngOf(t, photo(8, 8)), Endpoint: "fal-ai/bria/background/remove", Output: fal.Cutout}
}

// failure runs a request that must fail with the status, and checks that the
// message gives nothing away.
func failure(t *testing.T, client *fal.Client, request fal.Request, status int) string {
	t.Helper()
	mask, err := client.Mask(t.Context(), request)
	var failed *fal.Error
	if !errors.As(err, &failed) || failed.Status != status {
		t.Fatalf("got mask %d bytes and error %v, want status %d", len(mask), err, status)
	}
	for _, secret := range []string{testKey, "very-secret", "base64", "upstream says"} {
		if strings.Contains(err.Error(), secret) {
			t.Errorf("the error contains %q: %v", secret, err)
		}
	}
	return failed.Message
}

func TestListedModels(t *testing.T) {
	// A mask is brightness, not alpha: white on the right.
	whiteRight := image.NewGray(image.Rect(0, 0, 8, 8))
	for y := range 8 {
		for x := 4; x < 8; x++ {
			whiteRight.SetGray(x, y, color.Gray{255})
		}
	}
	for _, test := range []struct {
		endpoint string
		result   image.Image
		maskOnly bool
	}{
		{"fal-ai/birefnet/v2", whiteRight, true},
		{"fal-ai/bria/background/remove", cutout(8, 8), false},
		{"fal-ai/imageutils/rembg", cutout(8, 8), false},
	} {
		t.Run(test.endpoint, func(t *testing.T) {
			f := newFake(t)
			f.file = serve(pngOf(t, test.result))
			// The listed output wins over what the request says.
			data, err := f.client(nil).Mask(t.Context(), fal.Request{Image: pngOf(t, photo(20, 10)), Endpoint: test.endpoint})
			if err != nil {
				t.Fatal(err)
			}
			mask := gray(t, data)
			if got := mask.Bounds().Size(); got != image.Pt(20, 10) {
				t.Errorf("mask size = %v", got)
			}
			if mask.GrayAt(1, 5).Y != 0 || mask.GrayAt(18, 5).Y != 255 {
				t.Errorf("mask = %d left, %d right", mask.GrayAt(1, 5).Y, mask.GrayAt(18, 5).Y)
			}

			input := f.sent()
			want := 1
			if test.maskOnly {
				want = 2
				if input["mask_only"] != true {
					t.Errorf("mask_only = %v", input["mask_only"])
				}
			}
			if len(input) != want {
				t.Errorf("input has %d fields, want %d", len(input), want)
			}
			calls := f.recorded()
			if calls[0].header.Get("X-Fal-Store-IO") != "" {
				t.Error("history was turned off")
			}
			if calls[0].path != "/"+test.endpoint || calls[0].header.Get("X-Fal-Object-Lifecycle-Preference") != `{"expiration_duration_seconds":3600}` {
				t.Errorf("submit to %s with %v", calls[0].path, calls[0].header.Get("X-Fal-Object-Lifecycle-Preference"))
			}
			for _, c := range calls {
				want := "Key " + testKey
				if c.path == "/files/result" {
					want = ""
				}
				if c.authorization != want {
					t.Errorf("%s %s has authorization %q", c.method, c.path, c.authorization)
				}
			}
			if f.cancelled() {
				t.Error("a finished request was cancelled")
			}
		})
	}
}

func TestCustomEndpoint(t *testing.T) {
	f := newFake(t)
	req := request(t)
	req.Endpoint = "someone/model/v1.5"
	if _, err := f.client(nil).Mask(t.Context(), req); err != nil {
		t.Fatal(err)
	}
	if input := f.sent(); len(input) != 1 || input["image_url"] == nil {
		t.Errorf("a custom endpoint got %d fields", len(input))
	}
	req.Output = ""
	failure(t, f.client(nil), req, http.StatusBadRequest)
}

func TestEndpointIDs(t *testing.T) {
	for _, id := range []string{"a/b", "fal-ai/birefnet/v2", "owner/app_2.0/x"} {
		if !fal.ValidEndpoint(id) {
			t.Errorf("%q refused", id)
		}
	}
	for _, id := range []string{
		"", "a", "/a/b", "a/b/", "a//b", "../b", "a/..", "a/./b", "a/.b", "a/%2e%2e", "a/b?x=1", "a/b#c", `a\b/c`,
		"a b/c", "a:80/b", "//evil.example/a", "https://evil.example/a", "a@evil.example/b", "a/b\n", "a/" + strings.Repeat("b", 200),
	} {
		if fal.ValidEndpoint(id) {
			t.Errorf("%q accepted", id)
		}
		f := newFake(t)
		req := request(t)
		req.Endpoint = id
		failure(t, f.client(nil), req, http.StatusBadRequest)
		if len(f.recorded()) != 0 {
			t.Errorf("%q was sent", id)
		}
	}
}

func TestKey(t *testing.T) {
	f := newFake(t)
	key := ""
	client := f.client(func() (string, error) { return key, nil })
	if client.HasKey() {
		t.Error("an empty key counts")
	}
	failure(t, client, request(t), http.StatusUnauthorized)
	broken := f.client(func() (string, error) { return "", errors.New("keychain: " + testKey) })
	failure(t, broken, request(t), http.StatusUnauthorized)
	if len(f.recorded()) != 0 {
		t.Error("something was sent without a key")
	}
	// A key stored later is used without a new client.
	key = testKey + "\n"
	if _, err := client.Mask(t.Context(), request(t)); err != nil {
		t.Fatal(err)
	}
}

func TestDataURIResult(t *testing.T) {
	f := newFake(t)
	f.image = "data:image/png;base64," + base64.StdEncoding.EncodeToString(pngOf(t, cutout(4, 4)))
	data, err := f.client(nil).Mask(t.Context(), request(t))
	if err != nil {
		t.Fatal(err)
	}
	if mask := gray(t, data); mask.GrayAt(0, 0).Y != 0 || mask.GrayAt(7, 0).Y != 255 {
		t.Error("wrong mask")
	}
}

func TestRejection(t *testing.T) {
	for name, test := range map[string]struct {
		change func(*fake)
		status int
	}{
		"bad key":            {func(f *fake) { f.submitStatus = 401 }, 401},
		"forbidden":          {func(f *fake) { f.submitStatus = 403 }, 401},
		"unknown model":      {func(f *fake) { f.submitStatus = 404 }, 400},
		"too large":          {func(f *fake) { f.submitStatus = 413 }, 413},
		"invalid input":      {func(f *fake) { f.submitStatus = 422 }, 502},
		"server error":       {func(f *fake) { f.submitStatus = 500 }, 502},
		"status fails":       {func(f *fake) { f.statusCode = 500 }, 502},
		"request failed":     {func(f *fake) { f.states = []string{`{"status":"COMPLETED","error":"` + testKey + `"}`} }, 502},
		"unknown state":      {func(f *fake) { f.states = []string{`{"status":"LOST"}`} }, 502},
		"result rejected":    {func(f *fake) { f.resultStatus = 422 }, 502},
		"not an image":       {func(f *fake) { f.file = serve([]byte("nothing")) }, 502},
		"cutout all opaque":  {func(f *fake) { f.file = serve(jpegOf(t, photo(8, 8), 0)) }, 502},
		"download fails":     {func(f *fake) { f.file = http.NotFound }, 502},
		"plain http result":  {func(f *fake) { f.image = "http://example.com/a.png" }, 502},
		"result is no image": {func(f *fake) { f.image = "data:text/plain,hello" }, 502},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			test.change(f)
			failure(t, f.client(nil), request(t), test.status)
		})
	}
}

func TestTimeout(t *testing.T) {
	f := newFake(t)
	f.states = []string{`{"status":"IN_PROGRESS"}`}
	client := f.client(nil)
	fal.PointAt(client, f.URL, f.Client().Transport.(*http.Transport).TLSClientConfig, time.Second)
	failure(t, client, request(t), http.StatusGatewayTimeout)
	settle(t, client)
	if !f.cancelled() {
		t.Error("the request was not cancelled at fal")
	}
}

func TestCancel(t *testing.T) {
	for name, delay := range map[string]time.Duration{"while polling": 0, "while submitting": 500 * time.Millisecond} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			f.states = []string{`{"status":"IN_PROGRESS"}`}
			f.submitDelay = delay
			client := f.client(nil)
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			go func() {
				for len(f.recorded()) == 0 {
					time.Sleep(time.Millisecond)
				}
				time.Sleep(50 * time.Millisecond)
				cancel()
			}()
			if _, err := client.Mask(ctx, request(t)); !errors.Is(err, context.Canceled) {
				t.Fatalf("error = %v", err)
			}
			settle(t, client)
			if !f.cancelled() {
				t.Error("the request was not cancelled at fal")
			}
		})
	}
}

// bystander records whether anything at all reached it.
func bystander(t *testing.T) (*httptest.Server, *atomic.Int32) {
	var hits atomic.Int32
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		hits.Add(1)
		w.Write(pngOf(t, cutout(8, 8)))
	}))
	t.Cleanup(server.Close)
	return server, &hits
}

func TestKeyStaysOnTheQueue(t *testing.T) {
	other, hits := bystander(t)
	f := newFake(t)
	host, err := url.Parse(f.URL)
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"status_url", "response_url", "cancel_url"} {
		for _, address := range []string{
			other.URL + "/x",
			"http://" + host.Host + "/x",
			"https://" + host.Host + "@" + strings.TrimPrefix(other.URL, "https://") + "/x",
			"https://user@" + host.Host + "/x",
			"",
		} {
			f := newFake(t)
			f.urls = map[string]string{name: strings.ReplaceAll(address, host.Host, strings.TrimPrefix(f.URL, "https://"))}
			client := f.client(nil)
			failure(t, client, request(t), http.StatusBadGateway)
			settle(t, client)
			// A request that was accepted is still cancelled, unless its cancel address is the bad one.
			if name != "cancel_url" && !f.cancelled() {
				t.Errorf("%s %q: not cancelled", name, address)
			}
			if len(f.recorded()) > 2 {
				t.Errorf("%s %q: went on to poll", name, address)
			}
		}
	}

	t.Run("redirect", func(t *testing.T) {
		f := newFake(t)
		f.statusCode = http.StatusTemporaryRedirect
		f.urls = map[string]string{"location": other.URL}
		failure(t, f.client(nil), request(t), http.StatusBadGateway)
	})

	if n := hits.Load(); n != 0 {
		t.Errorf("another host got %d requests", n)
	}
}

func TestPrivateResultAddresses(t *testing.T) {
	// Both are on loopback, and neither is the address the fake's client allows.
	other, hits := bystander(t)
	port := other.URL[strings.LastIndex(other.URL, ":"):]
	for name, address := range map[string]string{
		"loopback":         other.URL,
		"name of loopback": "https://localhost" + port,
		"mapped loopback":  "https://[::ffff:127.0.0.1]" + port,
		"private":          "https://10.0.0.1/a.png",
		"metadata":         "https://169.254.169.254/latest",
	} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			f.image = address
			message := failure(t, f.client(nil), request(t), http.StatusBadGateway)
			if !strings.Contains(message, "not public") {
				t.Errorf("message = %q", message)
			}
		})
		t.Run("redirect to "+name, func(t *testing.T) {
			f := newFake(t)
			f.file = func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, address, http.StatusFound) }
			message := failure(t, f.client(nil), request(t), http.StatusBadGateway)
			if !strings.Contains(message, "not public") {
				t.Errorf("message = %q", message)
			}
		})
	}
	if n := hits.Load(); n != 0 {
		t.Errorf("a refused address got %d requests", n)
	}
}

func TestOversizedResult(t *testing.T) {
	const limit = 32 << 20
	endless := func(length bool) http.HandlerFunc {
		return func(w http.ResponseWriter, _ *http.Request) {
			if length {
				w.Header().Set("Content-Length", "33554433")
			}
			block := make([]byte, 1<<20)
			for range limit/len(block) + 1 {
				if _, err := w.Write(block); err != nil {
					return
				}
			}
		}
	}
	for name, change := range map[string]func(*fake){
		"announced": func(f *fake) { f.file = endless(true) },
		"streamed":  func(f *fake) { f.file = endless(false) },
		"data URI":  func(f *fake) { f.image = "data:image/png;base64," + strings.Repeat("AAAA", limit/3+2) },
	} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			change(f)
			if message := failure(t, f.client(nil), request(t), http.StatusBadGateway); !strings.Contains(message, "32 MB") {
				t.Errorf("message = %q", message)
			}
		})
	}
}

// bomb is a PNG header that announces a huge image.
func bomb() []byte {
	header := []byte("IHDR\x00\x01\x86\xa0\x00\x01\x86\xa0\x08\x06\x00\x00\x00")
	out := append([]byte("\x89PNG\r\n\x1a\n\x00\x00\x00\x0d"), header...)
	sum := crc32.ChecksumIEEE(header)
	return append(out, byte(sum>>24), byte(sum>>16), byte(sum>>8), byte(sum))
}

func TestImageLimits(t *testing.T) {
	f := newFake(t)
	req := request(t)
	req.Image = bomb()
	failure(t, f.client(nil), req, http.StatusRequestEntityTooLarge)
	req.Image = []byte("GIF89a")
	failure(t, f.client(nil), req, http.StatusBadRequest)
	req.Image = pngOf(t, photo(8, 8))[:40]
	failure(t, f.client(nil), req, http.StatusBadRequest)
	if len(f.recorded()) != 0 {
		t.Error("a refused photo was sent")
	}
	f.file = serve(bomb())
	failure(t, f.client(nil), request(t), http.StatusBadGateway)
}

func TestSentPhoto(t *testing.T) {
	red := func(c color.Color) bool { r, _, b, _ := c.RGBA(); return r > 0xc000 && b < 0x4000 }
	for name, test := range map[string]struct {
		image       []byte
		sent, mask  image.Point
		redAt       image.Point
		contentType string
	}{
		"large":         {pngOf(t, photo(4096, 1024)), image.Pt(2048, 512), image.Pt(4096, 1024), image.Pt(5, 5), "data:image/jpeg"},
		"rotated right": {jpegOf(t, photo(3000, 1000), 6), image.Pt(683, 2048), image.Pt(1000, 3000), image.Pt(300, 100), "data:image/jpeg"},
		"rotated left":  {jpegOf(t, photo(40, 20), 8), image.Pt(20, 40), image.Pt(20, 40), image.Pt(10, 35), "data:image/jpeg"},
		"half turn":     {jpegOf(t, photo(40, 20), 3), image.Pt(40, 20), image.Pt(40, 20), image.Pt(35, 10), "data:image/jpeg"},
		"mirrored":      {jpegOf(t, photo(40, 20), 2), image.Pt(40, 20), image.Pt(40, 20), image.Pt(35, 10), "data:image/jpeg"},
		"flipped":       {jpegOf(t, photo(40, 20), 4), image.Pt(40, 20), image.Pt(40, 20), image.Pt(5, 10), "data:image/jpeg"},
		"transposed":    {jpegOf(t, photo(40, 20), 5), image.Pt(20, 40), image.Pt(20, 40), image.Pt(10, 5), "data:image/jpeg"},
		"transversed":   {jpegOf(t, photo(40, 20), 7), image.Pt(20, 40), image.Pt(20, 40), image.Pt(10, 35), "data:image/jpeg"},
		"with alpha":    {pngOf(t, cutout(8, 8)), image.Pt(8, 8), image.Pt(8, 8), image.Pt(6, 4), "data:image/png"},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			data, err := f.client(nil).Mask(t.Context(), fal.Request{Image: test.image, Endpoint: "fal-ai/imageutils/rembg"})
			if err != nil {
				t.Fatal(err)
			}
			if got := gray(t, data).Bounds().Size(); got != test.mask {
				t.Errorf("mask size = %v, want %v", got, test.mask)
			}
			sent, img := f.sentImage()
			if got := img.Bounds().Size(); got != test.sent {
				t.Errorf("sent size = %v, want %v", got, test.sent)
			}
			if !red(img.At(test.redAt.X, test.redAt.Y)) {
				t.Errorf("the sent photo is not turned upright: %v at %v", img.At(test.redAt.X, test.redAt.Y), test.redAt)
			}
			if bytes.Contains(sent, []byte("Exif")) {
				t.Error("metadata was sent")
			}
			if uri, _ := f.sent()["image_url"].(string); !strings.HasPrefix(uri, test.contentType) {
				t.Errorf("sent as %.20s", uri)
			}
		})
	}
}

func TestCanceledBeforeSubmitSendsNothing(t *testing.T) {
	// Large enough that preparing it takes far longer than the delay.
	large := fal.Request{Image: pngOf(t, image.NewNRGBA(image.Rect(0, 0, 5000, 5000))), Endpoint: "fal-ai/imageutils/rembg"}
	for name, delay := range map[string]time.Duration{"already canceled": 0, "during preparation": 20 * time.Millisecond} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			if delay == 0 {
				cancel()
			} else {
				time.AfterFunc(delay, cancel)
			}
			if _, err := f.client(nil).Mask(ctx, large); !errors.Is(err, context.Canceled) {
				t.Fatalf("error = %v", err)
			}
			if calls := f.recorded(); len(calls) != 0 {
				t.Errorf("%d requests reached fal, the first %s %s", len(calls), calls[0].method, calls[0].path)
			}
		})
	}
}

func TestSlowCancelDoesNotDelayTheAnswer(t *testing.T) {
	f := newFake(t)
	f.states = []string{`{"status":"IN_PROGRESS"}`}
	f.cancelDelay = 4 * time.Second
	client := f.client(nil)
	fal.PointAt(client, f.URL, f.Client().Transport.(*http.Transport).TLSClientConfig, time.Second)

	start := time.Now()
	failure(t, client, request(t), http.StatusGatewayTimeout)
	if took := time.Since(start); took > 3*time.Second {
		t.Errorf("the answer took %v", took)
	}
	// The cancellation goes on, and Wait covers it.
	settle(t, client)
	if f.cancelAnswered.Load() != 1 {
		t.Error("Wait returned before the cancellation was answered")
	}
}

func TestShutdownFinishesCancellations(t *testing.T) {
	f := newFake(t)
	f.states = []string{`{"status":"IN_PROGRESS"}`}
	f.cancelDelay = time.Second
	app, err := server.Listen(server.Config{
		Files: fstest.MapFS{"index.html": {Data: []byte("<head></head>")}},
		Fal:   f.client(nil),
		Log:   slog.New(slog.DiscardHandler),
	})
	if err != nil {
		t.Fatal(err)
	}
	ctx, stop := context.WithCancel(t.Context())
	defer stop()
	served := make(chan error, 1)
	go func() { served <- app.Serve(ctx) }()

	answered := make(chan struct{})
	go func() {
		defer close(answered)
		sendPhoto(t, app.URL(), app.LaunchURL(), pngOf(t, photo(8, 8)))
	}()
	// For the first poll and the shutdown together.
	deadline := time.After(20 * time.Second)
	for len(f.recorded()) < 2 {
		select {
		case <-answered:
			t.Fatal("the photo was answered before its request was polled")
		case <-deadline:
			t.Fatal("the request was not polled")
		case <-time.After(time.Millisecond):
		}
	}
	stop()
	select {
	case err := <-served:
		if err != nil {
			t.Fatal(err)
		}
	case <-deadline:
		t.Fatal("the server did not stop")
	}
	if f.cancelAnswered.Load() != 1 {
		t.Error("the server stopped before the request at fal was cancelled")
	}
	<-answered
}

// sendPhoto posts to the app as the editor would, whatever becomes of it.
func sendPhoto(t *testing.T, app, launch string, image []byte) {
	response, err := newBrowser(t).Get(launch)
	if err != nil {
		t.Error(err)
		return
	}
	page, err := io.ReadAll(response.Body)
	response.Body.Close()
	if err != nil {
		t.Error(err)
		return
	}
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile("image", "me.png")
	if err != nil {
		t.Error(err)
		return
	}
	part.Write(image)
	writer.WriteField("endpoint", "fal-ai/imageutils/rembg")
	writer.Close()
	request, err := http.NewRequest("POST", app+"api/fal/mask", &body)
	if err != nil {
		t.Error(err)
		return
	}
	request.Header.Set("Content-Type", writer.FormDataContentType())
	request.Header.Set("X-Portraitator-Token", string(regexp.MustCompile(`setItem\("portraitator-token","([^"]+)"\)`).FindSubmatch(page)[1]))
	request.Header.Set("Origin", strings.TrimSuffix(app, "/"))
	if response, err := http.DefaultClient.Do(request); err == nil {
		response.Body.Close()
	}
}

// header is a PNG that announces a size and holds nothing.
func header(width, height uint32) []byte {
	chunk := binary.BigEndian.AppendUint32(binary.BigEndian.AppendUint32([]byte("IHDR"), width), height)
	chunk = append(chunk, 8, 0, 0, 0, 0)
	png := append([]byte("\x89PNG\r\n\x1a\n\x00\x00\x00\x0d"), chunk...)
	return binary.BigEndian.AppendUint32(png, crc32.ChecksumIEEE(chunk))
}

// A long thin image stays within the pixels allowed and takes gigabytes to decode.
func TestSideLimit(t *testing.T) {
	for _, image := range [][]byte{header(1, 1<<26), header(1<<26, 1), header(16385, 1), pngOf(t, photo(20000, 1))} {
		f := newFake(t)
		req := request(t)
		req.Image = image
		failure(t, f.client(nil), req, http.StatusRequestEntityTooLarge)
		if len(f.recorded()) != 0 {
			t.Error("a refused photo was sent")
		}
	}
	f := newFake(t)
	req := request(t)
	req.Image = pngOf(t, photo(16384, 2))
	if _, err := f.client(nil).Mask(t.Context(), req); err != nil {
		t.Errorf("a side at the limit: %v", err)
	}
	f.file = serve(pngOf(t, cutout(20000, 1)))
	failure(t, f.client(nil), request(t), http.StatusBadGateway)
}

func TestTwoMasksAtATime(t *testing.T) {
	f := newFake(t)
	f.states = []string{`{"status":"IN_PROGRESS"}`}
	client := f.client(nil)
	submitted := func() int {
		n := 0
		for _, c := range f.recorded() {
			if c.method == http.MethodPost {
				n++
			}
		}
		return n
	}
	req := request(t)
	start := func() (context.CancelFunc, <-chan error) {
		ctx, cancel := context.WithCancel(t.Context())
		done := make(chan error, 1)
		go func() {
			_, err := client.Mask(ctx, req)
			done <- err
		}()
		return cancel, done
	}
	waitFor := func(n int) {
		t.Helper()
		for deadline := time.Now().Add(10 * time.Second); submitted() < n; time.Sleep(time.Millisecond) {
			if time.Now().After(deadline) {
				t.Fatalf("%d submitted, want %d", submitted(), n)
			}
		}
	}
	first, firstDone := start()
	second, secondDone := start()
	waitFor(2)
	third, thirdDone := start()
	fourth, fourthDone := start()
	time.Sleep(200 * time.Millisecond)
	if n := submitted(); n != 2 {
		t.Fatalf("%d jobs at once", n)
	}
	// One that waits can give up.
	fourth()
	if err := <-fourthDone; !errors.Is(err, context.Canceled) {
		t.Errorf("error = %v", err)
	}
	first()
	<-firstDone
	waitFor(3)
	second()
	third()
	<-secondDone
	<-thirdDone
	settle(t, client)
}
