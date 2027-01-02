package renderhost

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestJobURLs(t *testing.T) {
	const page = "http://127.0.0.1:1234"
	handler := newJobHandler(page, []byte("photo"), []byte("mask"), nil, map[string][]byte{"a b/c": []byte("sand"), "z": []byte("sea")})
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
		if allowed := res.Header.Get("Access-Control-Allow-Origin"); res.StatusCode < 400 && allowed != page {
			t.Errorf("%s %s lets in %q", method, path, allowed)
		}
		return res.StatusCode, string(got)
	}

	for _, input := range []struct{ path, want string }{{handler.photoPath, "photo"}, {handler.maskPath, "mask"}, {handler.imagePaths["a b/c"], "sand"}, {handler.imagePaths["z"], "sea"}} {
		if code, body := request("GET", input.path, ""); code != http.StatusOK || body != input.want {
			t.Errorf("%s: %d %q", input.want, code, body)
		}
		if code, _ := request("GET", input.path, ""); code != http.StatusGone {
			t.Errorf("second read of the %s: %d", input.want, code)
		}
	}
	result := handler.resultPath + "/ascii.png"
	if code, _ := request("OPTIONS", result, ""); code != http.StatusNoContent {
		t.Errorf("preflight: %d", code)
	}
	if code, _ := request("POST", result, "image"); code != http.StatusOK {
		t.Errorf("result: %d", code)
	}
	if code, _ := request("POST", result, "other"); code != http.StatusGone {
		t.Errorf("second result: %d", code)
	}
	// Results become file names.
	for _, name := range []string{"..%2Fescape.png", "a%5Cb.png", "ascii.exe", "Ascii.png"} {
		if code, _ := request("POST", handler.resultPath+"/"+name, "x"); code == http.StatusOK {
			t.Errorf("result %q was taken", name)
		}
	}
	if got, ok := handler.take("ascii.png"); !ok || string(got) != "image" {
		t.Errorf("stored result: %q, %v", got, ok)
	}
	other := newJobHandler(page, nil, nil, nil, nil)
	if other.photoPath == handler.photoPath {
		t.Error("two jobs share a URL")
	}
}
