package renderhost

import (
	"crypto/rand"
	"io"
	"io/fs"
	"net/http"
	"sync/atomic"
)

// An 8192px image that does not compress is just over 256 MiB.
const maxResultBytes = 300 << 20

// jobHandler serves the web build and one job: the photo can be read once and
// the result written once, each at a path that cannot be guessed.
type jobHandler struct {
	*http.ServeMux
	photoPath, resultPath string
	result                chan []byte
}

func newJobHandler(files fs.FS, photo io.Reader) *jobHandler {
	job := "/job/" + rand.Text()
	h := &jobHandler{
		ServeMux:   http.NewServeMux(),
		photoPath:  job + "/photo",
		resultPath: job + "/result",
		result:     make(chan []byte, 1),
	}

	var photoUsed, resultUsed atomic.Bool
	h.Handle("GET /", http.FileServerFS(files))
	h.HandleFunc("GET "+h.photoPath, func(w http.ResponseWriter, _ *http.Request) {
		if photoUsed.Swap(true) {
			w.WriteHeader(http.StatusGone)
			return
		}
		// A failed copy means Chrome is gone, and the job reports that itself.
		_, _ = io.Copy(w, photo)
	})
	h.HandleFunc("POST "+h.resultPath, func(w http.ResponseWriter, r *http.Request) {
		if resultUsed.Swap(true) {
			w.WriteHeader(http.StatusGone)
			return
		}
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxResultBytes))
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		h.result <- body
	})
	return h
}
