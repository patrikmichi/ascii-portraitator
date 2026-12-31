package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"time"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
	"github.com/patrikmichi/ascii-portraitator/internal/generations"
)

const (
	// The pictures of one generation, a prompt of the longest kind and the part
	// headers around them.
	maxGenerationBytes = fal.MaxImages*maxImageBytes + 512<<10
	maxEstimateBytes   = 4 << 10
)

func (s *Server) generationRoutes(api func(string, http.HandlerFunc)) {
	available := func(handle http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if s.config.Fal == nil || s.config.Generations == nil {
				refuse(w, http.StatusNotFound, "Image generation is not available.")
				return
			}
			handle(w, r)
		}
	}
	api("GET /api/fal/catalog", available(s.catalog))
	api("POST /api/fal/estimate", available(s.estimate))
	api("POST /api/fal/generations", available(s.generate))
	api("GET /api/fal/generations", available(s.listGenerations))
	api("GET /api/fal/generations/{id}", available(s.generation))
	api("GET /api/fal/generations/{id}/file", available(s.generationFile))
	api("POST /api/fal/generations/{id}/cancel", available(s.cancelGeneration))
	api("DELETE /api/fal/generations/{id}", available(s.deleteGeneration))
}

func (s *Server) catalog(w http.ResponseWriter, _ *http.Request) {
	reply(w, http.StatusOK, fal.Catalog())
}

func (s *Server) estimate(w http.ResponseWriter, r *http.Request) {
	var request fal.EstimateRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxEstimateBytes))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&request); err != nil {
		refuse(w, http.StatusBadRequest, "The request needs an endpoint, a size and a number of pictures.")
		return
	}
	price, err := s.config.Fal.Estimate(r.Context(), request)
	if err != nil {
		s.failed(w, err)
		return
	}
	reply(w, http.StatusOK, price)
}

// failed answers with what an error means for the user.
func (s *Server) failed(w http.ResponseWriter, err error) {
	var failure *fal.Error
	switch {
	case errors.As(err, &failure):
		refuse(w, failure.Status, failure.Message)
	case errors.Is(err, generations.ErrBusy):
		refuse(w, http.StatusConflict, "Another picture is being generated. Wait for it or cancel it.")
	case errors.Is(err, generations.ErrElsewhere):
		refuse(w, http.StatusConflict, "Another open copy of the app is handling images. Use that one, or close it.")
	case errors.Is(err, generations.ErrRunning):
		refuse(w, http.StatusConflict, "Cancel the generation before deleting it.")
	case errors.Is(err, generations.ErrNotFound):
		refuse(w, http.StatusNotFound, "There is no such generation or it has no picture.")
	case errors.Is(err, generations.ErrClosed):
		refuse(w, http.StatusServiceUnavailable, "The app is closing.")
	default:
		s.config.Log.Error("generations", "error", err)
		refuse(w, http.StatusInternalServerError, "The results folder cannot be used.")
	}
}

func (s *Server) generate(w http.ResponseWriter, r *http.Request) {
	place, err := s.config.Generations.Reserve()
	if err != nil {
		// The body is left unread, which the connection does not survive.
		w.Header().Set("Connection", "close")
		s.failed(w, err)
		return
	}
	defer place.Release()
	tooLarge := fmt.Sprintf("A picture may be %d MB at most.", maxImageBytes>>20)
	if !s.readForm(w, r, maxGenerationBytes, tooLarge) {
		return
	}
	images, err := formImages(r.MultipartForm.File["image"])
	if errors.Is(err, errImageTooLarge) {
		refuse(w, http.StatusRequestEntityTooLarge, tooLarge)
		return
	}
	if err != nil {
		refuse(w, http.StatusBadRequest, "A picture cannot be read.")
		return
	}
	job, err := s.config.Fal.Prepare(r.Context(), fal.ImageRequest{
		Endpoint: r.PostFormValue("endpoint"),
		Prompt:   r.PostFormValue("prompt"),
		Size:     r.PostFormValue("size"),
		Images:   images,
	})
	if err != nil {
		s.failed(w, err)
		return
	}
	// A failure here was already one of Prepare.
	price, err := s.config.Fal.Estimate(r.Context(), fal.EstimateRequest{Endpoint: job.Endpoint, Size: job.Size, Images: job.Images})
	if err != nil {
		s.failed(w, err)
		return
	}
	// A page that left before this is not sent anything for.
	if r.Context().Err() != nil {
		return
	}
	started, err := place.Start(job, price)
	if err != nil {
		s.failed(w, err)
		return
	}
	reply(w, http.StatusAccepted, map[string]string{"id": started.ID})
}

var errImageTooLarge = errors.New("the image is too large")

func formImages(files []*multipart.FileHeader) ([][]byte, error) {
	images := make([][]byte, 0, len(files))
	// One picture more than allowed is enough to be refused for it.
	for _, header := range files[:min(len(files), fal.MaxImages+1)] {
		if header.Size > maxImageBytes {
			return nil, errImageTooLarge
		}
		file, err := header.Open()
		if err != nil {
			return nil, err
		}
		image, err := io.ReadAll(file)
		_ = file.Close()
		if err != nil {
			return nil, err
		}
		images = append(images, image)
	}
	return images, nil
}

// readForm reads a multipart body of at most limit bytes into memory, or
// answers why not.
func (s *Server) readForm(w http.ResponseWriter, r *http.Request, limit int64, tooLarge string) bool {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	// This fails only for a writer without a connection, which has no deadline
	// either. The server lifts the limit once the body is read to its end.
	_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(s.uploadTimeout))
	// The limit on memory is above the limit on the body, so no photo reaches the disk.
	err := r.ParseMultipartForm(2 * limit)
	if err == nil {
		// The server notices a browser that left only once the body is read to its end.
		_, err = io.Copy(io.Discard, r.Body)
	}
	if err != nil {
		var exceeded *http.MaxBytesError
		if errors.As(err, &exceeded) {
			refuse(w, http.StatusRequestEntityTooLarge, tooLarge)
			return false
		}
		refuse(w, http.StatusBadRequest, "The request is not a readable multipart form.")
		return false
	}
	return true
}

func (s *Server) listGenerations(w http.ResponseWriter, _ *http.Request) {
	reply(w, http.StatusOK, s.config.Generations.List())
}

func (s *Server) generation(w http.ResponseWriter, r *http.Request) {
	record, err := s.config.Generations.Get(r.PathValue("id"))
	if err != nil {
		s.failed(w, err)
		return
	}
	reply(w, http.StatusOK, record)
}

func (s *Server) generationFile(w http.ResponseWriter, r *http.Request) {
	file, record, err := s.config.Generations.File(r.PathValue("id"))
	if err != nil {
		s.failed(w, err)
		return
	}
	defer file.Close()
	w.Header().Set("Content-Type", record.Type)
	http.ServeContent(w, r, "", time.Time{}, file)
}

func (s *Server) cancelGeneration(w http.ResponseWriter, r *http.Request) {
	record, err := s.config.Generations.Cancel(r.PathValue("id"))
	if err != nil {
		s.failed(w, err)
		return
	}
	reply(w, http.StatusOK, record)
}

func (s *Server) deleteGeneration(w http.ResponseWriter, r *http.Request) {
	if err := s.config.Generations.Delete(r.PathValue("id")); err != nil {
		s.failed(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
