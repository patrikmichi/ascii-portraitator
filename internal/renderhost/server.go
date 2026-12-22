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
	// photoFailed gets the error of a photo that could not be read to its end.
	photoFailed chan error
}

func newJobHandler(files fs.FS, photo io.Reader) *jobHandler {
	job := "/job/" + rand.Text()
	h := &jobHandler{
		ServeMux:   http.NewServeMux(),
		photoPath:  job + "/photo",
		resultPath: job + "/result",
		result:     make(chan []byte, 1),

		photoFailed: make(chan error, 1),
	}

	var photoUsed, resultUsed atomic.Bool
	h.Handle("GET /", http.FileServerFS(files))
	h.HandleFunc("GET "+h.photoPath, func(w http.ResponseWriter, _ *http.Request) {
		if photoUsed.Swap(true) {
			w.WriteHeader(http.StatusGone)
			return
		}
		source := &sourceReader{reader: photo}
		if _, err := io.Copy(w, source); err != nil {
			// Otherwise the copy failed because Chrome is gone, and the job reports that.
			if source.err != nil {
				h.photoFailed <- source.err
			}
			// Ending the response normally would pass off a part of the photo as all of it.
			panic(http.ErrAbortHandler)
		}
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

// sourceReader keeps a read error apart from the write errors of a copy.
type sourceReader struct {
	reader io.Reader
	err    error
}

func (s *sourceReader) Read(p []byte) (int, error) {
	n, err := s.reader.Read(p)
	if err != nil && err != io.EOF {
		s.err = err
	}
	return n, err
}
