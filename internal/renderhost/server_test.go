package renderhost

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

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
