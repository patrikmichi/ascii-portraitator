package fal_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"io"
	"log"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"os"
	"regexp"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
	"github.com/patrikmichi/ascii-portraitator/internal/server"
)

func newBrowser(t *testing.T) *http.Client {
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Error(err)
	}
	return &http.Client{Jar: jar}
}

type lockedBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *lockedBuffer) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

// TestNothingSecretLeaves runs the local API against the fake fal.ai and looks
// for the key and the photo in all it answered and logged.
func TestNothingSecretLeaves(t *testing.T) {
	logs := &lockedBuffer{}
	logger := slog.New(slog.NewTextHandler(logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	previous := slog.Default()
	slog.SetDefault(logger)
	log.SetOutput(logs)
	t.Cleanup(func() { slog.SetDefault(previous); log.SetOutput(os.Stderr) })

	other, _ := bystander(t)
	upload := pngOf(t, photo(64, 64))
	seen := &strings.Builder{}

	// run starts the app against a fake, sends the photo and returns the answer.
	run := func(t *testing.T, change func(*fake), key func() (string, error), ctx context.Context) (*fake, int) {
		t.Helper()
		f := newFake(t)
		change(f)
		client := f.client(key)
		if strings.Contains(t.Name(), "timeout") {
			fal.PointAt(client, f.URL, f.Client().Transport.(*http.Transport).TLSClientConfig, time.Second)
		}
		app, err := server.Listen(server.Config{
			Files: fstest.MapFS{"index.html": {Data: []byte("<head></head>")}},
			Fal:   client,
			Log:   logger,
		})
		if err != nil {
			t.Fatal(err)
		}
		serving, stop := context.WithCancel(context.Background())
		done := make(chan error, 1)
		go func() { done <- app.Serve(serving) }()
		defer func() {
			stop()
			<-done
		}()

		record := func(response *http.Response) []byte {
			defer response.Body.Close()
			body, err := io.ReadAll(response.Body)
			if err != nil {
				t.Fatal(err)
			}
			response.Header.Write(seen)
			seen.Write(body)
			return body
		}
		response, err := newBrowser(t).Get(app.LaunchURL())
		if err != nil {
			t.Fatal(err)
		}
		token := regexp.MustCompile(`setItem\("portraitator-token","([^"]+)"\)`).FindSubmatch(record(response))[1]

		var body bytes.Buffer
		writer := multipart.NewWriter(&body)
		part, err := writer.CreateFormFile("image", "me.png")
		if err != nil {
			t.Fatal(err)
		}
		part.Write(upload)
		writer.WriteField("endpoint", "fal-ai/imageutils/rembg")
		writer.WriteField("output", "cutout")
		writer.Close()
		request, err := http.NewRequestWithContext(ctx, "POST", app.URL()+"api/fal/mask", &body)
		if err != nil {
			t.Fatal(err)
		}
		request.Header.Set("Content-Type", writer.FormDataContentType())
		request.Header.Set("X-Portraitator-Token", string(token))
		request.Header.Set("Origin", strings.TrimSuffix(app.URL(), "/"))
		response, err = http.DefaultClient.Do(request)
		if err != nil {
			if ctx.Err() == nil {
				t.Fatal(err)
			}
			// The browser left. The server notices and cancels at fal.
			deadline := time.Now().Add(5 * time.Second)
			for !f.cancelled() && time.Now().Before(deadline) {
				time.Sleep(5 * time.Millisecond)
			}
			return f, 0
		}
		record(response)
		return f, response.StatusCode
	}

	pending := func(f *fake) { f.states = []string{`{"status":"IN_PROGRESS"}`} }
	for name, test := range map[string]struct {
		change func(*fake)
		key    func() (string, error)
		status int
	}{
		"success":      {func(*fake) {}, nil, 200},
		"rejection":    {func(f *fake) { f.submitStatus = 422 }, nil, 502},
		"rejected key": {func(f *fake) { f.submitStatus = 401 }, nil, 401},
		"no key":       {func(*fake) {}, func() (string, error) { return "", nil }, 401},
		"timeout":      {pending, nil, 504},
		"oversized":    {func(f *fake) { f.image = "data:image/png;base64," + strings.Repeat("AAAA", 12<<20) }, nil, 502},
		"other host":   {func(f *fake) { f.urls = map[string]string{"status_url": other.URL} }, nil, 502},
		"private":      {func(f *fake) { f.image = other.URL }, nil, 502},
		"bad result":   {func(f *fake) { f.file = serve([]byte(testKey)) }, nil, 502},
	} {
		t.Run(name, func(t *testing.T) {
			if _, status := run(t, test.change, test.key, t.Context()); status != test.status {
				t.Errorf("status = %d, want %d", status, test.status)
			}
		})
	}
	t.Run("disconnect", func(t *testing.T) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		f, _ := run(t, func(f *fake) {
			pending(f)
			go func() {
				for len(f.recorded()) < 2 {
					time.Sleep(time.Millisecond)
				}
				cancel()
			}()
		}, nil, ctx)
		if !f.cancelled() {
			t.Error("the request was not cancelled at fal")
		}
	})

	if !strings.Contains(logs.String(), "fal mask failed") {
		t.Fatalf("the logs were not captured: %s", logs)
	}
	encoded := base64.StdEncoding.EncodeToString(upload)
	for where, text := range map[string]string{"responses": seen.String(), "logs": logs.String()} {
		for name, secret := range map[string]string{
			"key": testKey, "part of the key": "very-secret", "photo": string(upload[8:40]),
			"encoded photo": encoded[20:60], "sent photo": "/9j/", "data URI": "data:image", "upstream body": "upstream says",
		} {
			if strings.Contains(text, secret) {
				t.Errorf("the %s contain the %s", where, name)
			}
		}
	}
}
