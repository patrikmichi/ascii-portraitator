// Package server serves the web app and its local API on the loopback address.
package server

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
	"github.com/patrikmichi/ascii-portraitator/internal/models"
)

const (
	// DefaultPort is kept from one run to the next, because the browser stores
	// presets and models by address and port.
	DefaultPort = 47291

	// The page names these in web/src/masking.
	tokenKey    = "portraitator-token"
	tokenHeader = "X-Portraitator-Token"

	maxImageBytes = 8 << 20
	// Photos that may wait for fal.ai while others are worked on. Each is held in
	// memory, so there is no line without an end.
	maxWaitingMasks = 2
	// Room for the other fields and the part headers around the image.
	maxFormBytes = maxImageBytes + 64<<10

	// How long the body of a request may take to arrive.
	readTimeout   = 30 * time.Second
	uploadTimeout = 2 * time.Minute

	shutdownTimeout = 25 * time.Second
	// How long a link from LaunchURL can be opened.
	codeLife = time.Minute

	// Longer than one cancellation at fal.ai may take.
	cleanupTimeout = 15 * time.Second
)

// The system's table of types can give scripts a type that browsers refuse.
var contentTypes = map[string]string{
	".css":  "text/css; charset=utf-8",
	".js":   "text/javascript; charset=utf-8",
	".mjs":  "text/javascript; charset=utf-8",
	".wasm": "application/wasm",
}

// Config is what the server serves.
type Config struct {
	// Files is the web build, with index.html at its root.
	Files  fs.FS
	Models *models.Folder
	Fal    *fal.Client
	// Port to listen on. Zero means DefaultPort, or any free port when that one is taken.
	Port int
	// Log defaults to slog.Default.
	Log *slog.Logger
}

// Server is a listening server.
type Server struct {
	config   Config
	listener net.Listener
	// host and origin are what requests for this server name.
	host, origin string
	defaultTaken bool
	mux          *http.ServeMux

	// token opens the API. Only the answer to a launch link carries it.
	token string
	// launchPage stores the token in the tab, and launchPolicy lets only its
	// script run.
	launchPage, launchPolicy string
	page                     []byte

	// masks has a place for each photo that may be in memory for fal.ai.
	masks chan struct{}

	mu sync.Mutex
	// codes holds the unused codes of launch links and when each expires.
	codes                                map[string]time.Time
	codeLife, readTimeout, uploadTimeout time.Duration
}

// Listen binds the loopback address. Serve answers the requests.
func Listen(config Config) (*Server, error) {
	if config.Log == nil {
		config.Log = slog.Default()
	}
	index, err := fs.ReadFile(config.Files, "index.html")
	if err != nil {
		return nil, errors.New("this binary has no web app: build web/ first, then the binary")
	}
	token := rand.Text()
	// Marshalling escapes whatever could end the script element.
	quoted, err := json.Marshal(token)
	if err != nil {
		return nil, fmt.Errorf("encode the API token: %w", err)
	}
	// Session storage belongs to one origin, port included. A cookie would go to
	// every port of the address.
	script := fmt.Sprintf(`sessionStorage.setItem("%s",%s);location.replace("/")`, tokenKey, quoted)
	sum := sha256.Sum256([]byte(script))
	port := config.Port
	if port == 0 {
		port = DefaultPort
	}
	listener, err := net.Listen("tcp4", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)))
	defaultTaken := err != nil && config.Port == 0
	if defaultTaken {
		listener, err = net.Listen("tcp4", "127.0.0.1:0")
	}
	if err != nil {
		return nil, fmt.Errorf("listen on loopback: %w", err)
	}

	s := &Server{
		config:       config,
		listener:     listener,
		host:         listener.Addr().String(),
		defaultTaken: defaultTaken,
		mux:          http.NewServeMux(),
		token:        token,
		launchPage:   `<!doctype html><meta charset="utf-8"><title>ASCII Portraitator</title><script>` + script + `</script>`,
		launchPolicy: "default-src 'none'; script-src 'sha256-" + base64.StdEncoding.EncodeToString(sum[:]) +
			"'; frame-ancestors 'none'",
		page:          index,
		masks:         make(chan struct{}, fal.MaxJobs+maxWaitingMasks),
		codes:         map[string]time.Time{},
		codeLife:      codeLife,
		readTimeout:   readTimeout,
		uploadTimeout: uploadTimeout,
	}
	s.origin = "http://" + s.host
	s.routes()
	return s, nil
}

// DefaultPortTaken reports that the server listens elsewhere than on DefaultPort
// although none was asked for, so the browser will not find what it stored.
func (s *Server) DefaultPortTaken() bool { return s.defaultTaken }

// URL is the address of the editor. A tab that has not opened a link from
// LaunchURL gets the app without its local features.
func (s *Server) URL() string { return s.origin + "/" }

// LaunchURL returns a new link that gives the tab opening it access to the
// local API. It works once and expires soon, so ask for one each time.
func (s *Server) LaunchURL() string {
	code := rand.Text()
	s.mu.Lock()
	defer s.mu.Unlock()
	for old, expires := range s.codes {
		if time.Now().After(expires) {
			delete(s.codes, old)
		}
	}
	s.codes[code] = time.Now().Add(s.codeLife)
	return s.URL() + "?code=" + code
}

// redeem uses up the code of a launch link.
func (s *Server) redeem(code string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	found := ""
	// Every code is compared, in constant time, so that timing tells nothing.
	for known, expires := range s.codes {
		if subtle.ConstantTimeCompare([]byte(known), []byte(code)) == 1 && time.Now().Before(expires) {
			found = known
		}
	}
	delete(s.codes, found)
	return found != ""
}

// Serve answers requests until ctx is done, which also cancels the requests in
// progress. It returns once their cancellations at fal.ai have been sent.
func (s *Server) Serve(ctx context.Context) error {
	server := &http.Server{
		Handler:           s,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       s.readTimeout,
		IdleTimeout:       2 * time.Minute,
		BaseContext:       func(net.Listener) context.Context { return ctx },
		ErrorLog:          slog.NewLogLogger(s.config.Log.Handler(), slog.LevelWarn),
	}
	defer s.finish(context.WithoutCancel(ctx))
	failed := make(chan error, 1)
	go func() { failed <- server.Serve(s.listener) }()
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	// Requests in progress get time to cancel their work at fal.ai.
	shutdownCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), shutdownTimeout)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		return server.Close()
	}
	return nil
}

func (s *Server) finish(ctx context.Context) {
	if s.config.Fal == nil {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, cleanupTimeout)
	defer cancel()
	if err := s.config.Fal.Wait(ctx); err != nil {
		s.config.Log.Warn("stopped while a request to fal.ai was still being cancelled", "error", err)
	}
}

// ServeHTTP refuses requests that another web page could have caused.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	header := w.Header()
	// Threaded WebAssembly needs a cross-origin isolated page.
	header.Set("Cross-Origin-Opener-Policy", "same-origin")
	header.Set("Cross-Origin-Embedder-Policy", "require-corp")
	header.Set("Cross-Origin-Resource-Policy", "same-origin")
	header.Set("X-Content-Type-Options", "nosniff")
	// No other page may put the editor in a frame and steer clicks into it.
	header.Set("Content-Security-Policy", "frame-ancestors 'none'")
	header.Set("X-Frame-Options", "DENY")

	// A foreign name that resolves to this machine arrives with that name as Host.
	if r.Host != s.host {
		refuse(w, http.StatusForbidden, "Open the editor at "+s.URL())
		return
	}
	// Browsers leave Origin out of same-origin reads and page loads, but send it
	// with every other request.
	origin := r.Header.Values("Origin")
	read := r.Method == http.MethodGet || r.Method == http.MethodHead
	if len(origin) == 0 && !read || len(origin) > 0 && (len(origin) > 1 || origin[0] != s.origin) {
		refuse(w, http.StatusForbidden, "Requests from other pages are refused.")
		return
	}
	s.mux.ServeHTTP(w, r)
}

func (s *Server) routes() {
	api := func(pattern string, handle http.HandlerFunc) {
		s.mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			if subtle.ConstantTimeCompare([]byte(r.Header.Get(tokenHeader)), []byte(s.token)) != 1 {
				refuse(w, http.StatusForbidden, "This page has no access to this run of the app. Open the editor from the app again.")
				return
			}
			handle(w, r)
		})
	}
	api("GET /api/capabilities", s.capabilities)
	api("GET /api/models", s.listModels)
	api("GET /api/models/{id}/file", s.modelFile)
	api("POST /api/fal/mask", s.falMask)
	api("/api/", func(w http.ResponseWriter, _ *http.Request) {
		refuse(w, http.StatusNotFound, "There is no such API call.")
	})
	// A pattern with a method would conflict with the one for unknown API calls.
	static := func(pattern string, handle http.HandlerFunc) {
		s.mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodGet && r.Method != http.MethodHead {
				w.Header().Set("Allow", "GET, HEAD")
				http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
				return
			}
			handle(w, r)
		})
	}
	static("/{$}", s.index)
	static("/index.html", s.index)
	static("/", s.file)
}

// index serves the app, which is the same for everyone. A launch link gets the
// page that stores the token and moves on to the app.
func (s *Server) index(w http.ResponseWriter, r *http.Request) {
	header := w.Header()
	header.Set("Cache-Control", "no-store")
	body := s.page
	if query := r.URL.Query(); query.Has("code") {
		if r.Method != http.MethodGet || !s.redeem(query.Get("code")) {
			// The code does not stay in the address bar or the history.
			http.Redirect(w, r, "/", http.StatusSeeOther)
			return
		}
		header.Set("Content-Security-Policy", s.launchPolicy)
		header.Set("Referrer-Policy", "no-referrer")
		body = []byte(s.launchPage)
	}
	header.Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write(body) // the browser is gone
}

func (s *Server) file(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/")
	if info, err := fs.Stat(s.config.Files, name); err != nil || info.IsDir() {
		http.NotFound(w, r)
		return
	}
	if contentType, ok := contentTypes[path.Ext(name)]; ok {
		w.Header().Set("Content-Type", contentType)
	}
	http.ServeFileFS(w, r, s.config.Files, name)
}

func reply(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body) // the browser is gone
}

func refuse(w http.ResponseWriter, status int, message string) {
	reply(w, status, map[string]string{"error": message})
}

func (s *Server) capabilities(w http.ResponseWriter, _ *http.Request) {
	reply(w, http.StatusOK, map[string]bool{
		"models": s.config.Models != nil,
		"fal":    s.config.Fal != nil && s.config.Fal.HasKey(),
	})
}

func (s *Server) listModels(w http.ResponseWriter, _ *http.Request) {
	list := []models.Description{}
	if s.config.Models != nil {
		found, broken, err := s.config.Models.List()
		if err != nil {
			s.config.Log.Error("list models", "error", err)
			refuse(w, http.StatusInternalServerError, "The model folder cannot be read.")
			return
		}
		for _, err := range broken {
			s.config.Log.Warn("model left out", "error", err)
		}
		list = found
	}
	reply(w, http.StatusOK, list)
}

func (s *Server) modelFile(w http.ResponseWriter, r *http.Request) {
	if s.config.Models == nil {
		refuse(w, http.StatusNotFound, models.ErrNotFound.Error())
		return
	}
	file, err := s.config.Models.Open(r.PathValue("id"))
	if err != nil {
		s.config.Log.Warn("open model", "error", err)
		refuse(w, http.StatusNotFound, "This model is not in the model folder or cannot be used.")
		return
	}
	defer file.Close()
	w.Header().Set("Content-Type", "application/octet-stream")
	http.ServeContent(w, r, "", time.Time{}, file)
}

func (s *Server) falMask(w http.ResponseWriter, r *http.Request) {
	if s.config.Fal == nil {
		refuse(w, http.StatusNotFound, "fal.ai is not available.")
		return
	}
	// A place is taken before the body is read, and given back however the
	// request ends.
	select {
	case s.masks <- struct{}{}:
		defer func() { <-s.masks }()
	default:
		// The body is left unread, which the connection does not survive.
		w.Header().Set("Connection", "close")
		refuse(w, http.StatusServiceUnavailable, "The app is busy with other photos. Try again in a moment.")
		return
	}
	tooLarge := fmt.Sprintf("The image is larger than %d MB.", maxImageBytes>>20)
	r.Body = http.MaxBytesReader(w, r.Body, maxFormBytes)
	// This fails only for a writer without a connection, which has no deadline either.
	deadline := http.NewResponseController(w)
	_ = deadline.SetReadDeadline(time.Now().Add(s.uploadTimeout))
	// The limit on memory is above the limit on the body, so no photo reaches the disk.
	err := r.ParseMultipartForm(2 * maxFormBytes)
	if err == nil {
		// The server notices a browser that left only once the body is read to its end.
		_, err = io.Copy(io.Discard, r.Body)
	}
	if err != nil {
		var limit *http.MaxBytesError
		if errors.As(err, &limit) {
			refuse(w, http.StatusRequestEntityTooLarge, tooLarge)
			return
		}
		refuse(w, http.StatusBadRequest, "The request is not a readable multipart form.")
		return
	}

	// The wait for fal.ai that follows is not a slow body.
	_ = deadline.SetReadDeadline(time.Time{})

	files := r.MultipartForm.File["image"]
	if len(files) != 1 {
		refuse(w, http.StatusBadRequest, "The request needs one image.")
		return
	}
	if files[0].Size > maxImageBytes {
		refuse(w, http.StatusRequestEntityTooLarge, tooLarge)
		return
	}
	file, err := files[0].Open()
	if err != nil {
		refuse(w, http.StatusBadRequest, "The image cannot be read.")
		return
	}
	defer file.Close()
	image, err := io.ReadAll(file)
	if err != nil {
		refuse(w, http.StatusBadRequest, "The image cannot be read.")
		return
	}

	endpoint := r.PostFormValue("endpoint")
	start := time.Now()
	mask, err := s.config.Fal.Mask(r.Context(), fal.Request{
		Image:    image,
		Endpoint: endpoint,
		Output:   fal.Output(r.PostFormValue("output")),
	})
	// An invalid ID could be anything that was pasted into the field.
	if !fal.ValidEndpoint(endpoint) {
		endpoint = "invalid"
	}
	log := s.config.Log.With("endpoint", endpoint, "duration", time.Since(start).Round(time.Millisecond))
	var failure *fal.Error
	switch {
	case err == nil:
		log.Info("fal mask")
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(mask) // the browser is gone
	case errors.As(err, &failure):
		log.Warn("fal mask failed", "status", failure.Status, "error", failure.Message)
		refuse(w, failure.Status, failure.Message)
	default:
		log.Info("fal mask canceled")
		refuse(w, http.StatusBadGateway, "The request was canceled.")
	}
}
