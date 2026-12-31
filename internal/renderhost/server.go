package renderhost

import (
	"bytes"
	"crypto/rand"
	"maps"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"sync"
)

// An 8192px image that does not compress is just over 256 MiB.
const maxResultBytes = 300 << 20

// Results are named by the style or look they show, and these become file names.
var resultName = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,63}\.(png|svg|text)$`)

// jobHandler takes one job's inputs to the page and its results back. Each input
// can be read once and each result written once, at a path that cannot be
// guessed. The page has another origin, which alone is let in.
type jobHandler struct {
	*http.ServeMux
	photoPath, maskPath, picturePath, resultPath string
	// imagePaths are those of the named pictures.
	imagePaths map[string]string

	mu      sync.Mutex
	results map[string][]byte
}

func newJobHandler(origin string, photo, mask, picture []byte, images map[string][]byte) *jobHandler {
	job := "/job/" + rand.Text()
	h := &jobHandler{
		ServeMux:    http.NewServeMux(),
		photoPath:   job + "/photo",
		maskPath:    job + "/mask",
		picturePath: job + "/picture",
		resultPath:  job + "/result",
		results:     map[string][]byte{},
		imagePaths:  map[string]string{},
	}
	handle := func(pattern string, serve http.HandlerFunc) {
		h.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			serve(w, r)
		})
	}
	input := func(path string, data []byte) {
		var mu sync.Mutex
		used := false
		handle("GET "+path, func(w http.ResponseWriter, _ *http.Request) {
			mu.Lock()
			gone := used
			used = true
			mu.Unlock()
			if gone {
				w.WriteHeader(http.StatusGone)
				return
			}
			_, _ = w.Write(data) // Chrome is gone, and the job reports that
		})
	}
	input(h.photoPath, photo)
	if mask != nil {
		input(h.maskPath, mask)
	}
	if picture != nil {
		input(h.picturePath, picture)
	}
	// A name is the recipe's own, so the path holds a number.
	for i, name := range slices.Sorted(maps.Keys(images)) {
		h.imagePaths[name] = job + "/image/" + strconv.Itoa(i)
		input(h.imagePaths[name], images[name])
	}
	handle("OPTIONS "+h.resultPath+"/{file}", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		w.WriteHeader(http.StatusNoContent)
	})
	handle("POST "+h.resultPath+"/{file}", func(w http.ResponseWriter, r *http.Request) {
		file := r.PathValue("file")
		if !resultName.MatchString(file) {
			http.NotFound(w, r)
			return
		}
		var body bytes.Buffer
		if _, err := body.ReadFrom(http.MaxBytesReader(w, r.Body, maxResultBytes)); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		h.mu.Lock()
		defer h.mu.Unlock()
		if _, taken := h.results[file]; taken {
			w.WriteHeader(http.StatusGone)
			return
		}
		h.results[file] = body.Bytes()
	})
	return h
}

// take returns a result and forgets it.
func (h *jobHandler) take(file string) ([]byte, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	data, ok := h.results[file]
	delete(h.results, file)
	return data, ok
}
