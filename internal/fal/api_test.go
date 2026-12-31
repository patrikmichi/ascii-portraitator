package fal_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"io/fs"
	"log"
	"log/slog"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
	"github.com/patrikmichi/ascii-portraitator/internal/generations"
	"github.com/patrikmichi/ascii-portraitator/internal/server"
)

// app is the local API over a fake fal.ai.
type app struct {
	t           *testing.T
	url, origin string
	token       string
	dir         string
	client      *fal.Client
	// errors collects the messages of refusals and failed generations.
	errors strings.Builder
	quit   func()
}

func startApp(t *testing.T, client *fal.Client, dir string, logger *slog.Logger) *app {
	t.Helper()
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	store, err := generations.Open(dir, client, logger)
	if err != nil {
		t.Fatal(err)
	}
	listening, err := server.Listen(server.Config{
		Files:       fstest.MapFS{"index.html": {Data: []byte("<head></head>")}},
		Fal:         client,
		Generations: store,
		Log:         logger,
	})
	if err != nil {
		t.Fatal(err)
	}
	serving, stop := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- listening.Serve(serving) }()
	a := &app{t: t, url: listening.URL(), origin: strings.TrimSuffix(listening.URL(), "/"), dir: dir, client: client}
	stopped := false
	a.quit = func() {
		if !stopped {
			stopped = true
			stop()
			if err := <-done; err != nil {
				t.Error(err)
			}
			http.DefaultClient.CloseIdleConnections()
		}
	}
	t.Cleanup(a.quit)
	response, err := newBrowser(t).Get(listening.LaunchURL())
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	page, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	a.token = string(regexp.MustCompile(`setItem\("portraitator-token","([^"]+)"\)`).FindSubmatch(page)[1])
	return a
}

type answer struct {
	status int
	header http.Header
	body   []byte
}

func (a *app) do(method, path, kind string, body io.Reader) answer {
	a.t.Helper()
	request, err := http.NewRequestWithContext(a.t.Context(), method, a.url+path, body)
	if err != nil {
		a.t.Fatal(err)
	}
	request.Header.Set("X-Portraitator-Token", a.token)
	request.Header.Set("Origin", a.origin)
	request.Header.Set("Content-Type", kind)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		a.t.Fatal(err)
	}
	defer response.Body.Close()
	data, err := io.ReadAll(response.Body)
	if err != nil {
		a.t.Fatal(err)
	}
	if response.StatusCode >= 400 {
		a.errors.Write(data)
	}
	return answer{response.StatusCode, response.Header, data}
}

func (a *app) create(fields map[string]string, images ...[]byte) answer {
	a.t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	for _, image := range images {
		part, err := writer.CreateFormFile("image", "blob")
		if err != nil {
			a.t.Fatal(err)
		}
		part.Write(image)
	}
	for name, value := range fields {
		writer.WriteField(name, value)
	}
	writer.Close()
	return a.do("POST", "api/fal/generations", writer.FormDataContentType(), &body)
}

func edit() map[string]string {
	return map[string]string{"endpoint": "fal-ai/nano-banana-2/edit", "prompt": testPrompt, "size": "2K"}
}

// started creates a generation and returns its ID.
func (a *app) started(fields map[string]string, images ...[]byte) string {
	a.t.Helper()
	got := a.create(fields, images...)
	var body struct{ ID string }
	if err := json.Unmarshal(got.body, &body); err != nil || got.status != http.StatusAccepted || body.ID == "" {
		a.t.Fatalf("create: %d %s", got.status, got.body)
	}
	return body.ID
}

func (a *app) get(id string) generations.Generation {
	a.t.Helper()
	got := a.do("GET", "api/fal/generations/"+id, "", nil)
	var record generations.Generation
	if err := json.Unmarshal(got.body, &record); err != nil || got.status != 200 {
		a.t.Fatalf("get: %d %s", got.status, got.body)
	}
	return record
}

// ended waits for a generation to leave the running states.
func (a *app) ended(id string) generations.Generation {
	a.t.Helper()
	for deadline := time.Now().Add(20 * time.Second); ; time.Sleep(2 * time.Millisecond) {
		record := a.get(id)
		if record.State != generations.Running && record.State != generations.Cancelling {
			a.errors.WriteString(record.Error)
			return record
		}
		if time.Now().After(deadline) {
			a.t.Fatalf("still %s", record.State)
		}
	}
}

func submits(f *fake) (n int) {
	for _, c := range f.recorded() {
		if c.submit() {
			n++
		}
	}
	return n
}

func TestGenerationAPI(t *testing.T) {
	f := newFake(t)
	f.estimate = priced("0.160000000")
	dir := filepath.Join(t.TempDir(), "results")
	a := startApp(t, f.client(nil), dir, nil)

	if got := a.do("GET", "api/fal/catalog", "", nil); got.status != 200 || !bytes.Contains(got.body, []byte(`"endpoint":"fal-ai/nano-banana-2/edit","label":"Nano Banana 2","kind":"edit","minImages":1,"maxImages":4,"sizes":[{"size":"1K","usd":0.08},{"size":"2K","usd":0.12}],"asOf":"2026-12-31"}`)) {
		t.Errorf("catalog: %d %s", got.status, got.body)
	}
	got := a.do("POST", "api/fal/estimate", "application/json", strings.NewReader(`{"endpoint":"fal-ai/nano-banana-2/edit","size":"2K","images":2}`))
	if string(got.body) != `{"usd":0.16,"source":"live"}`+"\n" {
		t.Errorf("estimate: %d %s", got.status, got.body)
	}
	for _, body := range []string{`{`, `{"endpoint":"a/b","prompt":"x"}`, `{"endpoint":"bad"}`, `{"endpoint":"a/b","size":"` + strings.Repeat("x", 5000) + `"}`} {
		if got := a.do("POST", "api/fal/estimate", "application/json", strings.NewReader(body)); got.status != 400 {
			t.Errorf("estimate of %.40s: %d", body, got.status)
		}
	}

	upload := pngOf(t, photo(64, 64))
	id := a.started(edit(), upload, upload)
	record := a.ended(id)
	if record.State != generations.Done || record.Endpoint != "fal-ai/nano-banana-2/edit" || record.Prompt != testPrompt ||
		record.Size != "2K" || record.Images != 2 || record.Type != "image/png" || record.Error != "" ||
		record.Price.USD == nil || *record.Price.USD != 0.16 || record.Price.Source != "live" || time.Since(record.Created) > time.Minute {
		t.Errorf("record = %+v", record)
	}
	file := a.do("GET", "api/fal/generations/"+id+"/file", "", nil)
	if file.status != 200 || file.header.Get("Content-Type") != "image/png" || !bytes.Equal(file.body, pngOf(t, cutout(8, 8))) {
		t.Errorf("file: %d %s", file.status, file.header.Get("Content-Type"))
	}
	if runtime.GOOS != "windows" {
		entries, err := os.ReadDir(dir)
		if err != nil || len(entries) != 3 {
			t.Fatalf("entries = %v, %v", entries, err)
		}
		for path, want := range map[string]fs.FileMode{dir: 0o700, filepath.Join(dir, id+".json"): 0o600, filepath.Join(dir, id+".image"): 0o600} {
			info, err := os.Stat(path)
			if err != nil || info.Mode().Perm() != want {
				t.Errorf("%s: %v, %v", path, info.Mode(), err)
			}
		}
	}

	// A prompt alone, for a price that fal.ai cannot tell.
	f.estimate = ""
	second := a.started(map[string]string{"endpoint": "fal-ai/nano-banana-2", "prompt": testPrompt})
	if record := a.ended(second); record.State != generations.Done || record.Images != 0 || *record.Price.USD != 0.08 || record.Price.Source != "stored" || record.Price.AsOf != "2026-12-31" {
		t.Errorf("record = %+v", record)
	}

	// The results outlive the app.
	a.quit()
	a = startApp(t, f.client(nil), dir, nil)
	var list []generations.Generation
	got = a.do("GET", "api/fal/generations", "", nil)
	if err := json.Unmarshal(got.body, &list); err != nil || len(list) != 2 || list[0].ID != second || list[1].ID != id || list[1].State != generations.Done {
		t.Errorf("list: %d %s", got.status, got.body)
	}
	if got := a.do("DELETE", "api/fal/generations/"+id, "", nil); got.status != 204 {
		t.Errorf("delete: %d %s", got.status, got.body)
	}
	for _, call := range [][2]string{{"GET", id}, {"GET", id + "/file"}, {"DELETE", id}, {"POST", "nothing/cancel"}} {
		if got := a.do(call[0], "api/fal/generations/"+call[1], "", nil); got.status != 404 {
			t.Errorf("%v: %d", call, got.status)
		}
	}
}

func TestOneGenerationAtATime(t *testing.T) {
	f := newFake(t)
	running(f)
	a := startApp(t, f.client(nil), t.TempDir(), nil)
	upload := pngOf(t, photo(8, 8))
	id := a.started(edit(), upload)
	if got := a.create(edit(), upload); got.status != http.StatusConflict {
		t.Errorf("a second one: %d %s", got.status, got.body)
	}
	if got := a.do("DELETE", "api/fal/generations/"+id, "", nil); got.status != http.StatusConflict {
		t.Errorf("delete while running: %d", got.status)
	}
	if got := a.do("GET", "api/fal/generations/"+id+"/file", "", nil); got.status != 404 {
		t.Errorf("file while running: %d", got.status)
	}
	f.mu.Lock()
	f.states = []string{`{"status":"COMPLETED"}`}
	f.mu.Unlock()
	a.ended(id)
	if n := submits(f); n != 1 {
		t.Errorf("%d requests were submitted", n)
	}
	// The place is free as soon as the generation is seen to have ended.
	a.ended(a.started(edit(), upload))
}

func TestCancelThroughTheAPI(t *testing.T) {
	for name, test := range map[string]struct {
		change func(*fake)
		state  generations.State
	}{
		"before fal starts": {func(f *fake) {
			f.states, f.gone, f.submitDelay = []string{`{"status":"IN_QUEUE"}`}, true, 200*time.Millisecond
		}, generations.Cancelled},
		"while it runs": {func(f *fake) { running(f); f.afterCancel = []string{`{"status":"COMPLETED","error":"cancelled"}`} }, generations.Cancelled},
		"too late": {func(f *fake) {
			running(f)
			f.afterCancel = []string{`{"status":"IN_PROGRESS"}`, `{"status":"IN_PROGRESS"}`, `{"status":"COMPLETED"}`}
		}, generations.Done},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			test.change(f)
			a := startApp(t, f.client(nil), t.TempDir(), nil)
			id := a.started(edit(), pngOf(t, photo(8, 8)))
			waitFor(t, f, 2)
			var record generations.Generation
			got := a.do("POST", "api/fal/generations/"+id+"/cancel", "", nil)
			if err := json.Unmarshal(got.body, &record); err != nil || got.status != 200 || record.State != generations.Cancelling {
				t.Errorf("cancel: %d %s", got.status, got.body)
			}
			// Asking twice does no harm.
			if got := a.do("POST", "api/fal/generations/"+id+"/cancel", "", nil); got.status != 200 {
				t.Errorf("cancel again: %d", got.status)
			}
			if record := a.ended(id); record.State != test.state || record.Error != "" {
				t.Errorf("record = %+v", record)
			}
			status := 404
			if test.state == generations.Done {
				status = 200
			}
			if got := a.do("GET", "api/fal/generations/"+id+"/file", "", nil); got.status != status {
				t.Errorf("file: %d", got.status)
			}
			settle(t, a.client)
			if !f.cancelled() {
				t.Error("fal.ai was not asked to stop")
			}
		})
	}
}

func TestQuittingCancelsTheGeneration(t *testing.T) {
	f := newFake(t)
	running(f)
	dir := t.TempDir()
	a := startApp(t, f.client(nil), dir, nil)
	id := a.started(edit(), pngOf(t, photo(8, 8)))
	waitFor(t, f, 3)
	a.quit()
	if !f.cancelled() {
		t.Error("the request was not cancelled at fal")
	}
	a = startApp(t, f.client(nil), dir, nil)
	if record := a.get(id); record.State != generations.Cancelled || record.Error == "" {
		t.Errorf("record = %+v", record)
	}
}

func TestGenerationsThatCannotStart(t *testing.T) {
	f := newFake(t)
	a := startApp(t, f.client(nil), t.TempDir(), nil)
	small := pngOf(t, photo(8, 8))
	for name, test := range map[string]struct {
		fields map[string]string
		images [][]byte
		status int
	}{
		"no prompt":         {map[string]string{"endpoint": "fal-ai/nano-banana-2"}, nil, 400},
		"no picture":        {edit(), nil, 400},
		"not a picture":     {edit(), [][]byte{[]byte("hello")}, 400},
		"five pictures":     {edit(), [][]byte{small, small, small, small, small}, 400},
		"picture over 8 MB": {edit(), [][]byte{make([]byte, 8<<20+1)}, 413},
		"body over limit":   {edit(), [][]byte{make([]byte, 33<<20)}, 413},
	} {
		if got := a.create(test.fields, test.images...); got.status != test.status {
			t.Errorf("%s: %d %s", name, got.status, got.body)
		}
	}
	if got := a.do("POST", "api/fal/generations", "application/json", strings.NewReader("{}")); got.status != 400 {
		t.Errorf("not multipart: %d", got.status)
	}
	if len(f.recorded()) != 0 {
		t.Errorf("%d requests were sent", len(f.recorded()))
	}
	// Four pictures of the largest size fit, and no failure kept the place.
	large := make([]byte, 8<<20)
	copy(large, small)
	a.ended(a.started(edit(), large, large, large, large))

	a.quit()
	a = startApp(t, f.client(func() (string, error) { return "", nil }), t.TempDir(), nil)
	if got := a.create(edit(), small); got.status != 401 {
		t.Errorf("no key: %d %s", got.status, got.body)
	}
}

// TestAResultThatCannotBeKeptIsNotPaidFor takes the results folder away from a
// running app.
func TestAResultThatCannotBeKeptIsNotPaidFor(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Windows keeps a folder whose lock file is open")
	}
	f := newFake(t)
	dir := filepath.Join(t.TempDir(), "results")
	a := startApp(t, f.client(nil), dir, nil)
	if err := os.RemoveAll(dir); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(dir, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if got := a.create(edit(), pngOf(t, photo(8, 8))); got.status != 500 || submits(f) != 0 {
		t.Errorf("%d %s, %d submits", got.status, got.body, submits(f))
	}
}

// TestGenerationKeepsSecrets looks for the key, the prompt and the pictures in
// every error and log line of generations that succeed and fail.
func TestGenerationKeepsSecrets(t *testing.T) {
	logs := &lockedBuffer{}
	logger := slog.New(slog.NewTextHandler(logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	previous := slog.Default()
	slog.SetDefault(logger)
	log.SetOutput(logs)
	t.Cleanup(func() { slog.SetDefault(previous); log.SetOutput(os.Stderr) })

	other, reached := bystander(t)
	upload := pngOf(t, photo(64, 64))
	seen := &strings.Builder{}
	for name, test := range map[string]struct {
		change func(*fake)
		state  generations.State
	}{
		"success":      {func(*fake) {}, generations.Done},
		"refusal":      {func(f *fake) { f.submitStatus = 422 }, generations.Failed},
		"rejected key": {func(f *fake) { f.submitStatus = 401 }, generations.Failed},
		"time limit":   {running, generations.Failed},
		"oversized":    {func(f *fake) { f.image = "data:image/png;base64," + strings.Repeat("AAAA", 12<<20) }, generations.Failed},
		"private":      {func(f *fake) { f.image = other.URL }, generations.Failed},
		"other host":   {func(f *fake) { f.urls = map[string]string{"status_url": other.URL} }, generations.Failed},
		"bad result":   {func(f *fake) { f.file = serve([]byte(testKey + testPrompt)) }, generations.Failed},
		"estimate":     {func(f *fake) { f.estimateStatus = 500 }, generations.Done},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFake(t)
			test.change(f)
			client := f.client(nil)
			if name == "time limit" {
				fal.PointAt(client, f.URL, f.Client().Transport.(*http.Transport).TLSClientConfig, 500*time.Millisecond)
			}
			a := startApp(t, client, t.TempDir(), logger)
			record := a.ended(a.started(edit(), upload))
			if record.State != test.state || (record.State == generations.Failed) != (record.Error != "") {
				t.Errorf("record = %+v", record)
			}
			a.quit()
			seen.WriteString(a.errors.String())
		})
	}
	if reached.Load() != 0 {
		t.Error("another host was asked")
	}
	if !strings.Contains(logs.String(), "fal generation failed") {
		t.Fatalf("the logs were not captured: %s", logs)
	}
	encoded := base64.StdEncoding.EncodeToString(upload)
	for where, text := range map[string]string{"errors": seen.String(), "logs": logs.String()} {
		for name, secret := range map[string]string{
			"key": "very-secret", "prompt": "secret wish", "photo": string(upload[8:40]),
			"encoded photo": encoded[20:60], "sent photo": "/9j/", "data URI": "data:image", "upstream body": "upstream says",
		} {
			if strings.Contains(text, secret) {
				t.Errorf("the %s contain the %s", where, name)
			}
		}
	}
}

// A page that leaves before the request is sent must not pay for anything.
func TestPageThatLeftSendsNothing(t *testing.T) {
	f := newFake(t)
	f.holdEstimate = true
	a := startApp(t, f.client(nil), t.TempDir(), nil)

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	writer.WriteField("endpoint", "fal-ai/nano-banana-2")
	writer.WriteField("prompt", testPrompt)
	writer.Close()
	ctx, leave := context.WithCancel(t.Context())
	defer leave()
	request, err := http.NewRequestWithContext(ctx, "POST", a.url+"api/fal/generations", &body)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("X-Portraitator-Token", a.token)
	request.Header.Set("Origin", a.origin)
	request.Header.Set("Content-Type", writer.FormDataContentType())
	left := make(chan error, 1)
	go func() {
		response, err := http.DefaultClient.Do(request)
		if err == nil {
			response.Body.Close()
		}
		left <- err
	}()
	waitFor(t, f, 1)
	leave()
	if err := <-left; err == nil {
		t.Fatal("the request was answered")
	}

	// The place is free once the server is done with the request.
	for deadline := time.Now().Add(10 * time.Second); ; time.Sleep(5 * time.Millisecond) {
		got := a.do("POST", "api/fal/generations", "application/json", strings.NewReader("{}"))
		if got.status != http.StatusConflict {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the place was not given back")
		}
	}
	var list []generations.Generation
	if err := json.Unmarshal(a.do("GET", "api/fal/generations", "", nil).body, &list); err != nil || len(list) != 0 || submits(f) != 0 {
		t.Errorf("%d generations, %d submits, %v", len(list), submits(f), err)
	}
}

func TestSecondCopyOfTheApp(t *testing.T) {
	f := newFake(t)
	running(f)
	dir := t.TempDir()
	first := startApp(t, f.client(nil), dir, nil)
	id := first.started(edit(), pngOf(t, photo(8, 8)))
	second := startApp(t, f.client(nil), dir, nil)
	if record := second.get(id); record.State != generations.Running {
		t.Errorf("record = %+v", record)
	}
	for name, got := range map[string]answer{
		"create": second.create(edit(), pngOf(t, photo(8, 8))),
		"cancel": second.do("POST", "api/fal/generations/"+id+"/cancel", "", nil),
		"delete": second.do("DELETE", "api/fal/generations/"+id, "", nil),
	} {
		if got.status != http.StatusConflict || !strings.Contains(string(got.body), "Another open copy of the app") {
			t.Errorf("%s: %d %s", name, got.status, got.body)
		}
	}
	if record := first.get(id); record.State != generations.Running || submits(f) != 1 {
		t.Errorf("record = %+v, %d submits", record, submits(f))
	}
}

// A cancellation that fal.ai never confirms may still be charged.
func TestUnconfirmedCancelSaysSo(t *testing.T) {
	f := newFake(t)
	running(f)
	client := f.client(nil)
	fal.PointAt(client, f.URL, f.Client().Transport.(*http.Transport).TLSClientConfig, time.Second)
	a := startApp(t, client, t.TempDir(), nil)
	id := a.started(edit(), pngOf(t, photo(8, 8)))
	waitFor(t, f, 3)
	a.do("POST", "api/fal/generations/"+id+"/cancel", "", nil)
	if record := a.ended(id); record.State != generations.Cancelled || record.Error != fal.MayCharge {
		t.Errorf("record = %+v", record)
	}
}
