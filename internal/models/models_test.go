package models

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/iotest"
	"time"
)

func valid(id string) Description {
	return Description{ID: id, Label: "My model", InputSize: 320, Mean: [3]float64{0.5, 0.5, 0.5}, Std: [3]float64{1, 1, 1}}
}

func put(t *testing.T, dir, name, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func names(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var found []string
	for _, entry := range entries {
		if entry.Name() != lockName {
			found = append(found, entry.Name())
		}
	}
	return found
}

func ids(t *testing.T, f *Folder) (listed []string, broken int) {
	t.Helper()
	list, errs, err := f.List()
	if err != nil {
		t.Fatal(err)
	}
	for _, model := range list {
		listed = append(listed, model.ID)
	}
	return listed, len(errs)
}

func TestAddListOpenRemove(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "not", "yet")
	f := New(dir)
	if list, broken, err := f.List(); err != nil || len(broken) != 0 || list == nil || len(list) != 0 {
		t.Fatalf("a missing folder: %v %v %v", list, broken, err)
	}
	for _, id := range []string{"beta", "Alpha_1"} {
		if err := f.Add(valid(id), strings.NewReader("onnx "+id)); err != nil {
			t.Fatal(err)
		}
	}
	list, _, err := f.List()
	for i := range list {
		list[i].Revision = ""
	}
	if err != nil || len(list) != 2 || list[0] != valid("Alpha_1") || list[1] != valid("beta") {
		t.Fatalf("list = %v, %v", list, err)
	}
	if got := names(t, dir); !slices.Equal(got, []string{"Alpha_1.json", "Alpha_1.onnx", "beta.json", "beta.onnx"}) {
		t.Errorf("files = %v", got)
	}
	file, err := f.Open("beta")
	if err != nil {
		t.Fatal(err)
	}
	content, err := io.ReadAll(file)
	file.Close()
	if err != nil || string(content) != "onnx beta" {
		t.Errorf("content = %q, %v", content, err)
	}
	if err := f.Add(valid("beta"), strings.NewReader("other")); !errors.Is(err, ErrExists) {
		t.Errorf("add again: %v", err)
	}
	if err := f.Remove("beta"); err != nil {
		t.Fatal(err)
	}
	if err := f.Remove("beta"); !errors.Is(err, ErrNotFound) {
		t.Errorf("remove again: %v", err)
	}
	if _, err := f.Open("beta"); !errors.Is(err, ErrNotFound) {
		t.Errorf("open removed: %v", err)
	}
}

func TestFailedAddLeavesNothing(t *testing.T) {
	dir := t.TempDir()
	f := New(dir)
	f.maxModel = 8
	for name, source := range map[string]io.Reader{
		"too large":   strings.NewReader("123456789"),
		"empty":       strings.NewReader(""),
		"read failed": iotest.TimeoutReader(strings.NewReader("1234")),
	} {
		if err := f.Add(valid("m"), source); err == nil {
			t.Errorf("%s: no error", name)
		}
		if got := names(t, dir); len(got) != 0 {
			t.Errorf("%s: left %v", name, got)
		}
	}
	if err := f.Add(valid("m"), strings.NewReader("12345678")); err != nil {
		t.Errorf("at the limit: %v", err)
	}
}

func TestUnsafeIDs(t *testing.T) {
	base := t.TempDir()
	dir := filepath.Join(base, "models")
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	put(t, base, "secret.onnx", "secret")
	put(t, base, "secret.json", `{"label":"s","inputSize":1,"mean":[0,0,0],"std":[1,1,1]}`)
	f := New(dir)
	for _, id := range []string{"", ".", "..", "../secret", `..\secret`, "a/b", "a.b", ".hidden", "-a", strings.Repeat("a", 65), "/abs", "a\x00"} {
		if _, err := f.Open(id); !errors.Is(err, ErrNotFound) {
			t.Errorf("Open(%q) = %v", id, err)
		}
		if err := f.Remove(id); !errors.Is(err, ErrNotFound) {
			t.Errorf("Remove(%q) = %v", id, err)
		}
		if err := f.Add(valid(id), strings.NewReader("x")); err == nil {
			t.Errorf("Add(%q) accepted", id)
		}
	}
	if got := names(t, base); !slices.Equal(got, []string{"models", "secret.json", "secret.onnx"}) {
		t.Errorf("outside the folder: %v", got)
	}
}

func TestSymbolicLinksStayInside(t *testing.T) {
	base := t.TempDir()
	dir := filepath.Join(base, "models")
	if err := os.Mkdir(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	const description = `{"label":"s","inputSize":1,"mean":[0,0,0],"std":[1,1,1]}`
	put(t, base, "secret", "secret")
	put(t, base, "secret.json", description)
	link := func(target, name string) {
		if err := os.Symlink(target, filepath.Join(dir, name)); err != nil {
			if runtime.GOOS == "windows" {
				t.Skipf("cannot make symbolic links: %v", err)
			}
			t.Fatal(err)
		}
	}
	// A model that links out, one with a linked description and a link to a whole folder.
	put(t, dir, "model.json", description)
	link(filepath.Join(base, "secret"), "model.onnx")
	link(filepath.Join("..", "secret.json"), "other.json")
	put(t, dir, "other.onnx", "x")
	link("..", "up")

	f := New(dir)
	listed, broken := ids(t, f)
	if len(listed) != 0 || broken != 2 {
		t.Errorf("listed %v, %d broken", listed, broken)
	}
	for _, id := range []string{"model", "other"} {
		if file, err := f.Open(id); err == nil {
			file.Close()
			t.Errorf("Open(%q) followed a link out of the folder", id)
		}
	}
	if err := f.Remove("model"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(base, "secret")); err != nil {
		t.Errorf("removing a link removed its target: %v", err)
	}
	// Adding over a dangling link out of the folder must not write there.
	link(filepath.Join(base, "planted"), "new.onnx")
	if err := f.Add(valid("new"), strings.NewReader("model")); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(filepath.Join(base, "planted")); err == nil {
		t.Error("a file was written outside the folder")
	}
}

func TestBrokenModelsDoNotHideOthers(t *testing.T) {
	dir := t.TempDir()
	f := New(dir)
	if err := f.Add(valid("good"), strings.NewReader("onnx")); err != nil {
		t.Fatal(err)
	}
	const fields = `"inputSize":1,"mean":[0,0,0],"std":[1,1,1]`
	for id, description := range map[string]string{
		"syntax":     `{"label":`,
		"nolabel":    `{` + fields + `}`,
		"size":       `{"label":"a","inputSize":0,"mean":[0,0,0],"std":[1,1,1]}`,
		"short":      `{"label":"a","inputSize":1,"mean":[0,0],"std":[1,1,1]}`,
		"zerostd":    `{"label":"a","inputSize":1,"mean":[0,0,0],"std":[1,0,1]}`,
		"huge":       `{"label":"a",` + fields + `}` + strings.Repeat(" ", maxDescriptionBytes),
		"empty":      `{"label":"a",` + fields + `}`,
		"nomodel":    `{"label":"a",` + fields + `}`,
		"bad.name":   `{"label":"a",` + fields + `}`,
		"directory":  `{"label":"a",` + fields + `}`,
		"controlled": `{"label":"a\nb",` + fields + `}`,
	} {
		put(t, dir, id+".json", description)
		switch id {
		case "nomodel":
		case "empty":
			put(t, dir, id+".onnx", "")
		case "directory":
			if err := os.Mkdir(filepath.Join(dir, id+".onnx"), 0o700); err != nil {
				t.Fatal(err)
			}
		default:
			put(t, dir, id+".onnx", "x")
		}
	}
	if listed, broken := ids(t, f); !slices.Equal(listed, []string{"good"}) || broken != 11 {
		t.Errorf("listed %v, %d broken", listed, broken)
	}
	if err := f.Remove("syntax"); err != nil {
		t.Errorf("a broken model cannot be removed: %v", err)
	}
}

func TestDefaultDir(t *testing.T) {
	data := t.TempDir()
	t.Setenv("XDG_DATA_HOME", data)
	dir, err := DefaultDir()
	if err != nil || !filepath.IsAbs(dir) || !strings.HasSuffix(dir, filepath.Join("portraitator", "models")) {
		t.Fatalf("dir = %q, %v", dir, err)
	}
	if runtime.GOOS == "linux" && dir != filepath.Join(data, "portraitator", "models") {
		t.Errorf("dir = %q", dir)
	}
}

// gated holds back the first read until every reader has been asked for one.
type gated struct {
	io.Reader
	once sync.Once
	all  *sync.WaitGroup
}

func (g *gated) Read(p []byte) (int, error) {
	g.once.Do(func() {
		g.all.Done()
		g.all.Wait()
	})
	return g.Reader.Read(p)
}

func TestConcurrentAddsOfOneID(t *testing.T) {
	f := New(t.TempDir())
	var both, done sync.WaitGroup
	both.Add(2)
	var failures [2]error
	for i, content := range []string{"first", "second"} {
		done.Go(func() {
			model := valid("m")
			model.Label = content
			failures[i] = f.Add(model, &gated{Reader: strings.NewReader(content), all: &both})
		})
	}
	done.Wait()

	winner := "first"
	if failures[0] != nil {
		winner, failures[0], failures[1] = "second", failures[1], failures[0]
	}
	if failures[0] != nil || !errors.Is(failures[1], ErrExists) {
		t.Fatalf("errors = %v and %v, want one success and ErrExists", failures[0], failures[1])
	}
	list, _, err := f.List()
	if err != nil || len(list) != 1 {
		t.Fatalf("list = %v, %v", list, err)
	}
	file, err := f.Open("m")
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	content, err := io.ReadAll(file)
	if err != nil || list[0].Label != winner || string(content) != winner {
		t.Errorf("label %q with file %q, want both from %q", list[0].Label, content, winner)
	}
}

func TestInterruptedAddLeavesTheIDFree(t *testing.T) {
	dir := t.TempDir()
	put(t, dir, "m.onnx", "half")
	f := New(dir)
	if listed, broken := ids(t, f); len(listed) != 0 || broken != 0 {
		t.Errorf("listed %v, %d broken", listed, broken)
	}
	if err := f.Add(valid("m"), strings.NewReader("whole")); err != nil {
		t.Fatal(err)
	}
}

// Another process holds the lock and is killed, as a crash in an Add would.
func TestLockEndsWithItsProcess(t *testing.T) {
	const variable = "MODELS_TEST_LOCK_DIR"
	if dir := os.Getenv(variable); dir != "" {
		root, err := os.OpenRoot(dir)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := lock(root); err != nil {
			t.Fatal(err)
		}
		fmt.Println("locked")
		time.Sleep(time.Minute)
		return
	}

	dir := t.TempDir()
	holder := exec.Command(os.Args[0], "-test.run=^TestLockEndsWithItsProcess$")
	holder.Env = append(os.Environ(), variable+"="+dir)
	out, err := holder.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := holder.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = holder.Process.Kill() }()
	if line, err := bufio.NewReader(out).ReadString('\n'); err != nil || strings.TrimSpace(line) != "locked" {
		t.Fatalf("holder said %q, %v", line, err)
	}

	added := make(chan error, 1)
	go func() { added <- New(dir).Add(valid("m"), strings.NewReader("x")) }()
	select {
	case err := <-added:
		t.Fatalf("Add did not wait for the lock: %v", err)
	case <-time.After(300 * time.Millisecond):
	}
	if err := holder.Process.Kill(); err != nil {
		t.Fatal(err)
	}
	_ = holder.Wait() // it was killed
	select {
	case err := <-added:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the lock outlived its process")
	}
}

func TestStrictDescriptions(t *testing.T) {
	dir := t.TempDir()
	const good = `{"label":"a","inputSize":1,"mean":[0,0,0],"std":[1,1,1]}`
	for id, description := range map[string]string{
		"nullmean":     `{"label":"a","inputSize":1,"mean":[null,0.5,0.5],"std":[1,1,1]}`,
		"nullstd":      `{"label":"a","inputSize":1,"mean":[0,0,0],"std":[1,null,1]}`,
		"negativestd":  `{"label":"a","inputSize":1,"mean":[0,0,0],"std":[1,-1,1]}`,
		"infinite":     `{"label":"a","inputSize":1,"mean":[0,0,0],"std":[1,1e999,1]}`,
		"text":         good + " x",
		"secondobject": good + good,
		"bracket":      good + "]",
	} {
		put(t, dir, id+".json", description)
		put(t, dir, id+".onnx", "x")
	}
	put(t, dir, "spaced.json", good+"\n\n  ")
	put(t, dir, "spaced.onnx", "x")

	f := New(dir)
	if listed, broken := ids(t, f); len(listed) != 1 || listed[0] != "spaced" || broken != 7 {
		t.Errorf("listed %v, %d broken", listed, broken)
	}
	model := valid("negative")
	model.Std[2] = -0.5
	if err := f.Add(model, strings.NewReader("x")); err == nil {
		t.Error("a std below zero was added")
	}
}

func revision(t *testing.T, f *Folder) string {
	t.Helper()
	list, _, err := f.List()
	if err != nil || len(list) != 1 || list[0].Revision == "" {
		t.Fatalf("list = %v, %v", list, err)
	}
	return list[0].Revision
}

func TestRevisionFollowsTheModelFile(t *testing.T) {
	dir := t.TempDir()
	f := New(dir)
	if err := f.Add(valid("m"), strings.NewReader("first")); err != nil {
		t.Fatal(err)
	}
	seen := []string{revision(t, f)}
	if again := revision(t, f); again != seen[0] {
		t.Errorf("an unchanged model went from %q to %q", seen[0], again)
	}
	path := filepath.Join(dir, "m.onnx")
	modified := func(at time.Time) {
		if err := os.Chtimes(path, at, at); err != nil {
			t.Fatal(err)
		}
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	changed := func(name string) {
		t.Helper()
		now := revision(t, f)
		if slices.Contains(seen, now) {
			t.Errorf("%s: the revision %q was there before", name, now)
		}
		seen = append(seen, now)
	}
	// Replaced by hand with a file of the same size.
	put(t, dir, "m.onnx", "other")
	modified(info.ModTime().Add(time.Second))
	changed("same size")
	put(t, dir, "m.onnx", "longer than before")
	modified(info.ModTime())
	changed("same time")
}

func TestOutput(t *testing.T) {
	dir := t.TempDir()
	f := New(dir)
	const fields = `"label":"a","inputSize":1,"mean":[0,0,0],"std":[1,1,1]`
	for id, output := range map[string]string{
		"word": `"alpha"`, "case": `"Logits"`, "blank": `""`, "number": `1`, "null": `null`, "list": `["logits"]`,
	} {
		put(t, dir, id+".json", `{`+fields+`,"output":`+output+`}`)
		put(t, dir, id+".onnx", "x")
	}
	list, broken, err := f.List()
	if err != nil || len(list) != 0 || len(broken) != 6 {
		t.Fatalf("list = %v, broken = %v, %v", list, broken, err)
	}
	for _, err := range broken {
		if !strings.Contains(err.Error(), "output") {
			t.Errorf("the field is not named: %v", err)
		}
	}

	f = New(t.TempDir())
	want := map[string]string{"logits": "logits", "opacity": "opacity", "unset": ""}
	for id, output := range want {
		model := valid(id)
		model.Output = output
		if err := f.Add(model, strings.NewReader("x")); err != nil {
			t.Fatal(err)
		}
	}
	list, broken, err = f.List()
	if err != nil || len(list) != len(want) || len(broken) != 0 {
		t.Fatalf("list = %v, broken = %v, %v", list, broken, err)
	}
	for _, model := range list {
		if model.Output != want[model.ID] {
			t.Errorf("%s: output %q", model.ID, model.Output)
		}
		encoded, err := json.Marshal(model)
		if err != nil || strings.Contains(string(encoded), `"output"`) != (model.Output != "") {
			t.Errorf("%s: listed as %s, %v", model.ID, encoded, err)
		}
	}
	model := valid("wrong")
	model.Output = "alpha"
	if err := f.Add(model, strings.NewReader("x")); err == nil || !strings.Contains(err.Error(), "output") {
		t.Errorf("Add: %v", err)
	}
}
