package server

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"mime/multipart"
	"net"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
	"github.com/patrikmichi/ascii-portraitator/internal/models"
)

var files = fstest.MapFS{
	"index.html":      {Data: []byte("<!doctype html><html><head><title>t</title></head><body></body></html>")},
	"assets/app.js":   {Data: []byte("export {}")},
	"assets/ort.mjs":  {Data: []byte("export {}")},
	"assets/ort.wasm": {Data: []byte("\x00asm")},
}

func start(t *testing.T, config Config) *Server {
	t.Helper()
	config.Log = slog.New(slog.DiscardHandler)
	if config.Files == nil {
		config.Files = files
	}
	s, err := Listen(config)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- s.Serve(ctx) }()
	t.Cleanup(func() {
		cancel()
		if err := <-done; err != nil {
			t.Error(err)
		}
	})
	return s
}

type response struct {
	status int
	header http.Header
	body   string
}

// do sends a request as the editor would, after change has had its way with it.
func do(t *testing.T, s *Server, method, path string, body io.Reader, change func(*http.Request)) response {
	t.Helper()
	request, err := http.NewRequestWithContext(t.Context(), method, s.origin+path, body)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set(tokenHeader, s.token)
	if method != http.MethodGet {
		request.Header.Set("Origin", s.origin)
	}
	if change != nil {
		change(request)
	}
	answer, err := http.DefaultTransport.RoundTrip(request)
	if err != nil {
		t.Fatal(err)
	}
	defer answer.Body.Close()
	data, err := io.ReadAll(answer.Body)
	if err != nil {
		t.Fatal(err)
	}
	return response{answer.StatusCode, answer.Header, string(data)}
}

func errorOf(t *testing.T, r response) string {
	t.Helper()
	var body struct{ Error string }
	if err := json.Unmarshal([]byte(r.body), &body); err != nil || body.Error == "" {
		t.Errorf("status %d without an error message: %q", r.status, r.body)
	}
	return body.Error
}

func TestListensOnLoopbackOnly(t *testing.T) {
	s := start(t, Config{})
	if ip := s.listener.Addr().(*net.TCPAddr).IP; ip.String() != "127.0.0.1" {
		t.Errorf("listens on %v", ip)
	}
}

func TestPort(t *testing.T) {
	first := start(t, Config{})
	// The default port is taken, by the first server or by something else.
	second := start(t, Config{})
	if first.URL() == second.URL() {
		t.Fatal("two servers on one port")
	}
	port := second.listener.Addr().(*net.TCPAddr).Port
	if _, err := Listen(Config{Files: files, Port: port}); err == nil {
		t.Errorf("port %d was given out twice", port)
	}
}

func TestListenNeedsTheWebApp(t *testing.T) {
	for _, build := range []fstest.MapFS{{}, {"index.html": {Data: []byte("no head")}}} {
		if _, err := Listen(Config{Files: build}); err == nil {
			t.Error("listening without a usable page")
		}
	}
}

func TestPageAndToken(t *testing.T) {
	s := start(t, Config{})
	for _, path := range []string{"/", "/index.html"} {
		page := do(t, s, "GET", path, nil, func(r *http.Request) { r.Header.Del(tokenHeader) })
		meta := `<meta name="portraitator-token" content="` + s.token + `" /></head>`
		if page.status != 200 || !strings.Contains(page.body, meta) || strings.Contains(page.body, "<script") {
			t.Errorf("%s: %d %s", path, page.status, page.body)
		}
		if page.header.Get("Cache-Control") != "no-store" {
			t.Errorf("%s: Cache-Control = %q", path, page.header.Get("Cache-Control"))
		}
	}
	if other := start(t, Config{}); other.token == s.token || len(s.token) < 26 {
		t.Error("the token is not random")
	}
}

func TestIsolationHeadersAndTypes(t *testing.T) {
	s := start(t, Config{})
	for path, contentType := range map[string]string{
		"/":                 "text/html; charset=utf-8",
		"/assets/app.js":    "text/javascript; charset=utf-8",
		"/assets/ort.mjs":   "text/javascript; charset=utf-8",
		"/assets/ort.wasm":  "application/wasm",
		"/api/capabilities": "application/json",
		"/api/nothing":      "application/json",
		"/nothing":          "text/plain; charset=utf-8",
	} {
		got := do(t, s, "GET", path, nil, nil)
		for name, want := range map[string]string{
			"Content-Type":                 contentType,
			"Cross-Origin-Opener-Policy":   "same-origin",
			"Cross-Origin-Embedder-Policy": "require-corp",
			"Cross-Origin-Resource-Policy": "same-origin",
			"X-Content-Type-Options":       "nosniff",
			"Content-Security-Policy":      "frame-ancestors 'none'",
			"X-Frame-Options":              "DENY",
		} {
			if got.header.Get(name) != want {
				t.Errorf("%s: %s = %q, want %q", path, name, got.header.Get(name), want)
			}
		}
	}
	if got := do(t, s, "GET", "/assets/", nil, nil); got.status != 404 {
		t.Errorf("a folder is listed: %d", got.status)
	}
}

func TestRefusedRequests(t *testing.T) {
	s := start(t, Config{Models: models.New(t.TempDir()), Fal: fal.New(nil)})
	port := strconv.Itoa(s.listener.Addr().(*net.TCPAddr).Port)
	host := func(h string) func(*http.Request) { return func(r *http.Request) { r.Host = h } }
	origin := func(o ...string) func(*http.Request) { return func(r *http.Request) { r.Header["Origin"] = o } }
	token := func(value string) func(*http.Request) {
		return func(r *http.Request) { r.Header.Set(tokenHeader, value) }
	}

	refused := map[string]func(*http.Request){
		"rebound name":     host("evil.example:" + port),
		"other name":       host("localhost:" + port),
		"other port":       host("127.0.0.1:1"),
		"no port":          host("127.0.0.1"),
		"foreign origin":   origin("https://evil.example"),
		"opaque origin":    origin("null"),
		"other scheme":     origin("https://127.0.0.1:" + port),
		"other local port": origin("http://127.0.0.1:1"),
		"two origins":      origin(s.origin, "https://evil.example"),
		"no token":         func(r *http.Request) { r.Header.Del(tokenHeader) },
		"wrong token":      token(strings.Repeat("A", len(s.token))),
		"part of token":    token(s.token[1:]),
	}
	calls := [][2]string{
		{"GET", "/api/capabilities"}, {"GET", "/api/models"}, {"GET", "/api/models/x/file"},
		{"POST", "/api/fal/mask"}, {"GET", "/api/other"},
	}
	for name, change := range refused {
		for _, call := range calls {
			got := do(t, s, call[0], call[1], nil, change)
			if got.status != http.StatusForbidden {
				t.Errorf("%s, %s %s: %d", name, call[0], call[1], got.status)
			}
			errorOf(t, got)
		}
		if strings.Contains(name, "token") {
			continue
		}
		if got := do(t, s, "GET", "/", nil, change); got.status != 403 || strings.Contains(got.body, s.token) {
			t.Errorf("%s: the page answered %d", name, got.status)
		}
	}

	// Browsers send Origin with everything but reads.
	if got := do(t, s, "POST", "/api/fal/mask", nil, origin()); got.status != 403 {
		t.Errorf("POST without Origin: %d", got.status)
	}
	if got := do(t, s, "GET", "/api/capabilities", nil, nil); got.status != 200 {
		t.Errorf("GET without Origin: %d", got.status)
	}
	if got := do(t, s, "GET", "/api/capabilities", nil, origin(s.origin)); got.status != 200 {
		t.Errorf("GET with its own Origin: %d", got.status)
	}
}

func TestModels(t *testing.T) {
	folder := models.New(filepath.Join(t.TempDir(), "models"))
	s := start(t, Config{Models: folder})
	if got := do(t, s, "GET", "/api/models", nil, nil); got.body != "[]\n" {
		t.Errorf("no models = %q", got.body)
	}
	model := models.Description{ID: "mine", Label: "Mine", InputSize: 320, Mean: [3]float64{0.5, 0.5, 0.5}, Std: [3]float64{1, 1, 1}}
	if err := folder.Add(model, strings.NewReader("onnx bytes")); err != nil {
		t.Fatal(err)
	}
	const want = `[{"id":"mine","label":"Mine","inputSize":320,"mean":[0.5,0.5,0.5],"std":[1,1,1]}]` + "\n"
	if got := do(t, s, "GET", "/api/models", nil, nil); got.body != want || got.header.Get("Cache-Control") != "no-store" {
		t.Errorf("models = %q", got.body)
	}
	if got := do(t, s, "GET", "/api/models/mine/file", nil, nil); got.status != 200 || got.body != "onnx bytes" {
		t.Errorf("file = %d %q", got.status, got.body)
	}
	for _, id := range []string{"other", "..%2Fmine", "%2e%2e%2f%2e%2e%2fetc%2fpasswd", "mine.json"} {
		got := do(t, s, "GET", "/api/models/"+id+"/file", nil, nil)
		if got.status != 404 {
			t.Errorf("%s: %d", id, got.status)
		}
		errorOf(t, got)
	}
}

func TestCapabilities(t *testing.T) {
	key := ""
	s := start(t, Config{Models: models.New(t.TempDir()), Fal: fal.New(func() (string, error) { return key, nil })})
	// The key is looked up per request, so that login and logout work while the server runs.
	for _, test := range []struct{ key, want string }{
		{"", `{"fal":false,"models":true}`},
		{"a-key", `{"fal":true,"models":true}`},
		{"", `{"fal":false,"models":true}`},
	} {
		key = test.key
		if got := do(t, s, "GET", "/api/capabilities", nil, nil); got.body != test.want+"\n" {
			t.Errorf("key %q: %s", test.key, got.body)
		}
	}
}

func form(t *testing.T, images ...[]byte) (io.Reader, func(*http.Request)) {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	for _, image := range images {
		part, err := writer.CreateFormFile("image", "blob")
		if err != nil {
			t.Fatal(err)
		}
		part.Write(image)
	}
	writer.WriteField("endpoint", "fal-ai/imageutils/rembg")
	writer.WriteField("output", "cutout")
	writer.Close()
	return &body, func(r *http.Request) { r.Header.Set("Content-Type", writer.FormDataContentType()) }
}

// The form is complete within the limit, and the body goes on past it.
func TestMaskRequestWithTrailingData(t *testing.T) {
	s := start(t, Config{Fal: fal.New(func() (string, error) { return "a-key", nil })})
	body, typed := form(t, []byte("not an image"))
	complete, err := io.ReadAll(body)
	if err != nil {
		t.Fatal(err)
	}
	padded := append(complete, make([]byte, maxFormBytes+1024-len(complete))...)
	got := do(t, s, "POST", "/api/fal/mask", bytes.NewReader(padded), typed)
	if got.status != http.StatusRequestEntityTooLarge {
		t.Errorf("status = %d %s", got.status, got.body)
	}
	errorOf(t, got)
}

func TestMaskRequests(t *testing.T) {
	s := start(t, Config{Fal: fal.New(func() (string, error) { return "a-key", nil })})
	for name, test := range map[string]struct {
		images [][]byte
		status int
	}{
		"no image":         {nil, 400},
		"two images":       {[][]byte{{1}, {2}}, 400},
		"not an image":     {[][]byte{[]byte("hello")}, 400},
		"image over 8 MB":  {[][]byte{make([]byte, maxImageBytes+1)}, 413},
		"body over limit":  {[][]byte{make([]byte, maxFormBytes)}, 413},
		"image at the cap": {[][]byte{make([]byte, maxImageBytes)}, 400},
	} {
		body, typed := form(t, test.images...)
		got := do(t, s, "POST", "/api/fal/mask", body, typed)
		if got.status != test.status {
			t.Errorf("%s: %d %s", name, got.status, got.body)
		}
		errorOf(t, got)
	}
	got := do(t, s, "POST", "/api/fal/mask", strings.NewReader("{}"), nil)
	if got.status != 400 {
		t.Errorf("not multipart: %d", got.status)
	}
}
