package renderhost

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"testing/iotest"
)

func TestJobPhotoReadError(t *testing.T) {
	broken := errors.New("disk gone")
	files := fstest.MapFS{"headless.html": {Data: []byte("page")}}
	// Enough to reach the client before the reader fails.
	photo := io.MultiReader(strings.NewReader(strings.Repeat("x", 1<<16)), iotest.ErrReader(broken))
	handler := newJobHandler(files, photo)
	server := httptest.NewServer(handler)
	defer server.Close()

	res, err := server.Client().Get(server.URL + handler.photoPath)
	if err == nil {
		_, err = io.ReadAll(res.Body)
		res.Body.Close()
	}
	if err == nil {
		t.Error("the truncated photo arrived as a success")
	}
	select {
	case got := <-handler.photoFailed:
		if !errors.Is(got, broken) {
			t.Errorf("recorded error: %v", got)
		}
	default:
		t.Error("the read error was not recorded")
	}
}

func TestJobURLsWorkOnce(t *testing.T) {
	files := fstest.MapFS{"headless.html": {Data: []byte("page")}}
	handler := newJobHandler(files, strings.NewReader("photo"))
	server := httptest.NewServer(handler)
	defer server.Close()

	request := func(method, path, body string) (int, string) {
		t.Helper()
		req, err := http.NewRequest(method, server.URL+path, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		res, err := server.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		got, err := io.ReadAll(res.Body)
		if err != nil {
			t.Fatal(err)
		}
		return res.StatusCode, string(got)
	}

	if code, body := request("GET", "/headless.html", ""); code != http.StatusOK || body != "page" {
		t.Errorf("page: %d %q", code, body)
	}
	if code, body := request("GET", handler.photoPath, ""); code != http.StatusOK || body != "photo" {
		t.Errorf("photo: %d %q", code, body)
	}
	if code, _ := request("GET", handler.photoPath, ""); code != http.StatusGone {
		t.Errorf("second photo read: %d", code)
	}
	if code, _ := request("POST", handler.resultPath, "image"); code != http.StatusOK {
		t.Errorf("result: %d", code)
	}
	if code, _ := request("POST", handler.resultPath, "other"); code != http.StatusGone {
		t.Errorf("second result: %d", code)
	}
	if got := string(<-handler.result); got != "image" {
		t.Errorf("stored result: %q", got)
	}
	if other := newJobHandler(files, nil); other.photoPath == handler.photoPath {
		t.Error("two jobs share a URL")
	}
}
