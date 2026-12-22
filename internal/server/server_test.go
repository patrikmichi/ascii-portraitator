package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
	"github.com/patrikmichi/ascii-portraitator/internal/models"
)

var files = fstest.MapFS{
	"index.html":      {Data: []byte("<!doctype html><html><head><title>t</title></head><body></body></html>")},
	"assets/app.js":   {Data: []byte("export {}")},
	"assets/ort.mjs":  {Data: []byte("export {}")},
	"assets/ort.wasm": {Data: []byte("\x00asm")},
}

func start(t *testing.T, config Config, adjust ...func(*Server)) *Server {
	t.Helper()
	config.Log = slog.New(slog.DiscardHandler)
	if config.Files == nil {
		config.Files = files
	}
	s, err := Listen(config)
	if err != nil {
		t.Fatal(err)
	}
	for _, change := range adjust {
		change(s)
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
	// Hold the default port. Servers of tests in other packages give it up soon,
	// and anything else that has it keeps it, which serves as well.
	address := net.JoinHostPort("127.0.0.1", strconv.Itoa(DefaultPort))
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		if holder, err := net.Listen("tcp4", address); err == nil {
			defer func() { _ = holder.Close() }()
			break
		}
	}
	s := start(t, Config{})
	port := s.listener.Addr().(*net.TCPAddr).Port
	if port == DefaultPort || !s.DefaultPortTaken() {
		t.Errorf("port %d, taken %v", port, s.DefaultPortTaken())
	}
	if _, err := Listen(Config{Files: files, Port: port}); err == nil {
		t.Errorf("port %d was given out twice", port)
	}
	if _, err := Listen(Config{Files: files, Port: DefaultPort}); err == nil {
		t.Error("a port that was asked for was replaced")
	}
}

func TestListenNeedsTheWebApp(t *testing.T) {
	for _, build := range []fstest.MapFS{{}, {"index.html": {Data: []byte("no head")}}} {
		if _, err := Listen(Config{Files: build}); err == nil {
			t.Error("listening without a usable page")
		}
	}
}

// visit loads an address as a browser does, following redirects with its cookies.
func visit(t *testing.T, browser *http.Client, address string) response {
	t.Helper()
	answer, err := browser.Get(address)
	if err != nil {
		t.Fatal(err)
	}
	defer answer.Body.Close()
	body, err := io.ReadAll(answer.Body)
	if err != nil {
		t.Fatal(err)
	}
	if answer.Request.URL.RawQuery != "" {
		t.Errorf("the code stayed in the address %s", answer.Request.URL)
	}
	if answer.Header.Get("Cache-Control") != "no-store" {
		t.Errorf("Cache-Control = %q", answer.Header.Get("Cache-Control"))
	}
	return response{answer.StatusCode, answer.Header, string(body)}
}

func browser(t *testing.T) *http.Client {
	t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	return &http.Client{Jar: jar}
}

func TestOnlyAnOpenedBrowserGetsTheToken(t *testing.T) {
	s := start(t, Config{})
	meta := `<meta name="portraitator-token" content="` + s.token + `" /></head>`
	plain := string(files["index.html"].Data)
	without := func(name string, got response) {
		t.Helper()
		if got.status != 200 || got.body != plain {
			t.Errorf("%s: %d %s", name, got.status, got.body)
		}
	}
	with := func(name string, got response) {
		t.Helper()
		if got.status != 200 || !strings.Contains(got.body, meta) || strings.Contains(got.body, "<script") {
			t.Errorf("%s: %d %s", name, got.status, got.body)
		}
	}
	if strings.Contains(s.URL(), "code") {
		t.Errorf("URL() = %s", s.URL())
	}
	for _, path := range []string{"", "index.html", "?code=", "?code=guess"} {
		without(path, visit(t, browser(t), s.URL()+path))
	}

	first, link := browser(t), s.LaunchURL()
	with("the link", visit(t, first, link))
	with("a reload", visit(t, first, s.URL()))
	with("index.html", visit(t, first, s.URL()+"index.html"))
	without("a used link", visit(t, browser(t), link))
	// An old link does not take the session away.
	with("a used link again", visit(t, first, link))

	second := browser(t)
	with("a new link", visit(t, second, s.LaunchURL()))

	s.codeLife = time.Millisecond
	late := s.LaunchURL()
	time.Sleep(20 * time.Millisecond)
	without("an expired link", visit(t, browser(t), late))

	cookies := first.Jar.Cookies(mustParse(t, s.URL()))
	if len(cookies) != 1 || cookies[0].Value == s.token || len(cookies[0].Value) < 26 {
		t.Fatalf("cookies = %v", cookies)
	}
	// The attributes a jar does not give back.
	s.codeLife = time.Minute
	exchange, err := http.NewRequestWithContext(t.Context(), "GET", s.LaunchURL(), nil)
	if err != nil {
		t.Fatal(err)
	}
	answer, err := http.DefaultTransport.RoundTrip(exchange)
	if err != nil {
		t.Fatal(err)
	}
	answer.Body.Close()
	set := answer.Cookies()
	if answer.StatusCode != http.StatusSeeOther || answer.Header.Get("Location") != "/" || len(set) != 1 ||
		!set[0].HttpOnly || set[0].SameSite != http.SameSiteStrictMode || set[0].Path != "/" {
		t.Errorf("exchange: %d %v", answer.StatusCode, set)
	}

	// Another run gives the cookie no worth, and overwrites no other port's.
	other := start(t, Config{})
	request, err := http.NewRequestWithContext(t.Context(), "GET", other.URL(), nil)
	if err != nil {
		t.Fatal(err)
	}
	request.AddCookie(cookies[0])
	got, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer got.Body.Close()
	body, err := io.ReadAll(got.Body)
	if err != nil || strings.Contains(string(body), "portraitator-token") {
		t.Errorf("another run accepted the cookie: %s %v", body, err)
	}
	if other.cookie == s.cookie || other.token == s.token {
		t.Error("two runs share a name or a token")
	}
}

func mustParse(t *testing.T, address string) *url.URL {
	t.Helper()
	u, err := url.Parse(address)
	if err != nil {
		t.Fatal(err)
	}
	return u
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

// stall announces a body, sends a little of it and waits for the server to give up.
func stall(t *testing.T, s *Server, path string) string {
	t.Helper()
	connection, err := net.Dial("tcp", s.host)
	if err != nil {
		t.Fatal(err)
	}
	defer connection.Close()
	fmt.Fprintf(connection, "POST %s HTTP/1.1\r\nHost: %s\r\nOrigin: %s\r\n%s: %s\r\n"+
		"Content-Type: multipart/form-data; boundary=b\r\nContent-Length: 1000\r\n\r\n--b\r\n",
		path, s.host, s.origin, tokenHeader, s.token)
	if err := connection.SetReadDeadline(time.Now().Add(10 * time.Second)); err != nil {
		t.Fatal(err)
	}
	answer, err := io.ReadAll(connection)
	if err != nil {
		t.Fatalf("%s: the server is still waiting: %v", path, err)
	}
	return string(answer)
}

func TestSlowBodies(t *testing.T) {
	key := func() (string, error) {
		// Longer than a body may take, which by now is read.
		time.Sleep(time.Second)
		return "", nil
	}
	s := start(t, Config{Fal: fal.New(key)}, func(s *Server) {
		s.readTimeout, s.uploadTimeout = 300*time.Millisecond, 600*time.Millisecond
	})
	// An upload gets longer than other bodies.
	began := time.Now()
	if answer := stall(t, s, "/api/fal/mask"); !strings.HasPrefix(answer, "HTTP/1.1 400") {
		t.Errorf("upload: %q", answer)
	}
	if took := time.Since(began); took < 500*time.Millisecond {
		t.Errorf("the upload was cut off after %v", took)
	}
	stall(t, s, "/api/nothing")

	body, typed := form(t, []byte("image"))
	if got := do(t, s, "POST", "/api/fal/mask", body, typed); got.status != http.StatusUnauthorized {
		t.Errorf("after the upload: %d %s", got.status, got.body)
	}
}
