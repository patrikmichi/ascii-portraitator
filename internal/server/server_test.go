package server

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"testing/fstest"
	"time"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
	"github.com/patrikmichi/ascii-portraitator/internal/generations"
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
		// The next server may get the same port, and a request sent on a
		// connection kept from this one fails.
		http.DefaultClient.CloseIdleConnections()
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
	// Browsers would send a cookie to every port of the address.
	if cookies := answer.Header.Values("Set-Cookie"); len(cookies) != 0 {
		t.Errorf("%s %s sets a cookie: %v", method, path, cookies)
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
	if _, err := Listen(Config{Files: fstest.MapFS{}}); err == nil {
		t.Error("listening without a page")
	}
}

// open sends a request for an address, as typed or as followed from a link.
func open(t *testing.T, s *Server, address string) response {
	t.Helper()
	path, ours := strings.CutPrefix(address, s.origin)
	if !ours {
		t.Fatalf("%s is not an address of this server", address)
	}
	return do(t, s, "GET", path, nil, func(r *http.Request) { r.Header.Del(tokenHeader) })
}

// without reports an answer to path that carries the token or is not the one
// everyone gets.
func without(t *testing.T, s *Server, path string, got response) {
	t.Helper()
	if strings.Contains(fmt.Sprint(got.header, got.body), s.token) {
		t.Errorf("%s: the token is in %d %v %s", path, got.status, got.header, got.body)
	}
	if strings.Contains(path, "code=") {
		if got.status != http.StatusSeeOther || got.header.Get("Location") != "/" {
			t.Errorf("%s: %d to %q", path, got.status, got.header.Get("Location"))
		}
	} else if got.status != http.StatusOK || got.body != string(files["index.html"].Data) {
		t.Errorf("%s: %d %s", path, got.status, got.body)
	}
	if got.header.Get("Cache-Control") != "no-store" {
		t.Errorf("%s: Cache-Control = %q", path, got.header.Get("Cache-Control"))
	}
}

func codeOf(t *testing.T, s *Server) string {
	t.Helper()
	path, found := strings.CutPrefix(s.LaunchURL(), s.URL()+"?code=")
	if !found {
		t.Fatal("a launch link has no code")
	}
	return path
}

func TestALaunchLinkStoresTheToken(t *testing.T) {
	s := start(t, Config{})
	got := open(t, s, s.LaunchURL())
	script := `sessionStorage.setItem("portraitator-token","` + s.token + `");location.replace("/")`
	if got.status != http.StatusOK || !strings.HasSuffix(got.body, "<script>"+script+"</script>") || strings.Count(got.body, "<script") != 1 {
		t.Errorf("%d %s", got.status, got.body)
	}
	sum := sha256.Sum256([]byte(script))
	for name, want := range map[string]string{
		"Content-Type":                 "text/html; charset=utf-8",
		"Content-Security-Policy":      "default-src 'none'; script-src 'sha256-" + base64.StdEncoding.EncodeToString(sum[:]) + "'; frame-ancestors 'none'",
		"Cache-Control":                "no-store",
		"Referrer-Policy":              "no-referrer",
		"Cross-Origin-Opener-Policy":   "same-origin",
		"Cross-Origin-Embedder-Policy": "require-corp",
		"Cross-Origin-Resource-Policy": "same-origin",
		"X-Content-Type-Options":       "nosniff",
		"X-Frame-Options":              "DENY",
	} {
		if got.header.Get(name) != want {
			t.Errorf("%s = %q, want %q", name, got.header.Get(name), want)
		}
	}
}

func TestOnlyAValidCodeGetsTheToken(t *testing.T) {
	s := start(t, Config{})
	if strings.Contains(s.URL(), "code") {
		t.Errorf("URL() = %s", s.URL())
	}
	answersWithout := func(path string) {
		t.Helper()
		without(t, s, path, open(t, s, s.URL()+path))
	}
	for _, path := range []string{"", "index.html", "?code=", "?code=guess", "index.html?code=guess"} {
		answersWithout(path)
	}

	used := codeOf(t, s)
	unused := codeOf(t, s)
	// Only reading the page uses up a code.
	head := do(t, s, "HEAD", "/?code="+used, nil, nil)
	if head.status != http.StatusSeeOther {
		t.Errorf("HEAD: %d", head.status)
	}
	if got := open(t, s, s.URL()+"?code="+used); !strings.Contains(got.body, s.token) {
		t.Errorf("the link: %d %s", got.status, got.body)
	}
	answersWithout("?code=" + used)
	answersWithout("")
	answersWithout("index.html")
	if got := open(t, s, s.URL()+"?code="+unused); !strings.Contains(got.body, s.token) {
		t.Errorf("another link: %d %s", got.status, got.body)
	}

	other := start(t, Config{})
	answersWithout("?code=" + codeOf(t, other))
	if other.token == s.token {
		t.Error("two runs share a token")
	}

	s.codeLife = time.Millisecond
	late := codeOf(t, s)
	time.Sleep(20 * time.Millisecond)
	answersWithout("?code=" + late)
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
	client := fal.New(nil)
	results, err := generations.Open(filepath.Join(t.TempDir(), "results"), client, nil)
	if err != nil {
		t.Fatal(err)
	}
	s := start(t, Config{Models: models.New(t.TempDir()), Fal: client, Generations: results})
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
		{"GET", "/api/fal/catalog"}, {"POST", "/api/fal/estimate"}, {"POST", "/api/fal/generations"},
		{"GET", "/api/fal/generations"}, {"GET", "/api/fal/generations/x"}, {"GET", "/api/fal/generations/x/file"},
		{"POST", "/api/fal/generations/x/cancel"}, {"DELETE", "/api/fal/generations/x"},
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
	listed, _, err := folder.List()
	if err != nil || len(listed) != 1 || listed[0].Revision == "" {
		t.Fatalf("list = %v, %v", listed, err)
	}
	want := `[{"id":"mine","label":"Mine","inputSize":320,"mean":[0.5,0.5,0.5],"std":[1,1,1],"revision":"` + listed[0].Revision + `"}]` + "\n"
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

// announce sends the headers of a request and only the start of its body.
func announce(t *testing.T, s *Server, path string) net.Conn {
	t.Helper()
	connection, err := net.Dial("tcp", s.host)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = connection.Close() })
	fmt.Fprintf(connection, "POST %s HTTP/1.1\r\nHost: %s\r\nOrigin: %s\r\n%s: %s\r\n"+
		"Content-Type: multipart/form-data; boundary=b\r\nContent-Length: 1000\r\n\r\n--b\r\n",
		path, s.host, s.origin, tokenHeader, s.token)
	return connection
}

// stall announces a body, sends a little of it and waits for the server to give up.
func stall(t *testing.T, s *Server, path string) string {
	t.Helper()
	connection := announce(t, s, path)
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

// refusedAsBusy sends photos that the server has no place for: one that never
// arrives, so the answer cannot depend on reading it, and one sent in full.
func refusedAsBusy(t *testing.T, s *Server) {
	t.Helper()
	connection := announce(t, s, "/api/fal/mask")
	if err := connection.SetReadDeadline(time.Now().Add(10 * time.Second)); err != nil {
		t.Fatal(err)
	}
	answer, err := http.ReadResponse(bufio.NewReader(connection), nil)
	if err != nil {
		t.Fatalf("with every place taken: %v", err)
	}
	defer answer.Body.Close()
	data, err := io.ReadAll(answer.Body)
	if err != nil {
		t.Fatal(err)
	}
	_ = connection.Close()

	body, typed := form(t, make([]byte, maxImageBytes))
	for _, got := range []response{
		{answer.StatusCode, answer.Header, string(data)},
		do(t, s, "POST", "/api/fal/mask", body, typed),
	} {
		if got.status != http.StatusServiceUnavailable || !strings.HasPrefix(errorOf(t, got), "The app is busy") {
			t.Errorf("with every place taken: %d %s", got.status, got.body)
		}
	}
}

// maskStatus sends a photo and returns the status of the answer.
func maskStatus(t *testing.T, s *Server) int {
	t.Helper()
	body, typed := form(t, []byte("image"))
	return do(t, s, "POST", "/api/fal/mask", body, typed).status
}

// Every photo being worked on or waiting is held in memory.
func TestMaskAdmission(t *testing.T) {
	const places = 4
	var waiting atomic.Int32
	release := make(chan struct{})
	// The key is asked for once the photo has been read, and without one the
	// request then fails with 401.
	s := start(t, Config{Fal: fal.New(func() (string, error) {
		waiting.Add(1)
		<-release
		return "", nil
	})})
	statuses := make(chan int, places)
	for range places {
		body, typed := form(t, []byte("image"))
		go func() { statuses <- do(t, s, "POST", "/api/fal/mask", body, typed).status }()
	}
	for deadline := time.Now().Add(10 * time.Second); waiting.Load() < places; time.Sleep(time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("%d requests were let in, want %d", waiting.Load(), places)
		}
	}
	refusedAsBusy(t, s)
	close(release)
	for range places {
		if status := <-statuses; status != http.StatusUnauthorized {
			t.Errorf("a request that was let in: %d", status)
		}
	}

	// Requests that fail give their places back.
	for range places + 1 {
		if got := do(t, s, "POST", "/api/fal/mask", strings.NewReader("{}"), nil); got.status != 400 {
			t.Fatalf("not multipart: %d %s", got.status, got.body)
		}
		if status := maskStatus(t, s); status != http.StatusUnauthorized {
			t.Fatalf("after a failure: %d", status)
		}
	}

	// So do requests that are canceled while their photos arrive.
	var uploads []net.Conn
	for range places {
		uploads = append(uploads, announce(t, s, "/api/fal/mask"))
	}
	for deadline := time.Now().Add(10 * time.Second); len(s.masks) < places; time.Sleep(time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("%d uploads were let in", len(s.masks))
		}
	}
	refusedAsBusy(t, s)
	for _, upload := range uploads {
		_ = upload.Close()
	}
	for deadline := time.Now().Add(10 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		status := maskStatus(t, s)
		if status == http.StatusUnauthorized && len(s.masks) == 0 {
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("places were not given back: %d, %d taken", status, len(s.masks))
		}
	}
}
