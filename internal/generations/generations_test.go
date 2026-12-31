package generations_test

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"

	"github.com/patrikmichi/ascii-portraitator/internal/fal"
	"github.com/patrikmichi/ascii-portraitator/internal/generations"
)

func open(t *testing.T, dir string) *generations.Store {
	t.Helper()
	store, err := generations.Open(dir, fal.New(nil), nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(store.Close)
	return store
}

func write(t *testing.T, dir, name, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestTheFolderIsMadeOnlyWhenNeeded(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "results")
	if list := open(t, dir).List(); len(list) != 0 {
		t.Errorf("list = %v", list)
	}
	if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the folder was made: %v", err)
	}
}

func TestEarlierGenerations(t *testing.T) {
	dir := t.TempDir()
	write(t, dir, "OLD.json", `{"id":"OLD","state":"done","type":"image/png","prompt":"a hat","created":"2026-01-02T00:00:00Z"}`)
	write(t, dir, "OLD.image", "pixels")
	write(t, dir, "CUT.json", `{"id":"CUT","state":"running","created":"2026-01-03T00:00:00Z"}`)
	write(t, dir, "STOP.json", `{"id":"STOP","state":"cancelling","created":"2026-01-01T00:00:00Z"}`)
	write(t, dir, "bad.json", "junk")
	write(t, dir, "other.json", `{"id":"../../elsewhere","state":"done"}`)
	open(t, dir)
	// What became of an interrupted request is written down.
	store := open(t, dir)
	list := store.List()
	if len(list) != 3 || list[0].ID != "CUT" || list[1].ID != "OLD" || list[2].ID != "STOP" {
		t.Fatalf("list = %+v", list)
	}
	for _, record := range []generations.Generation{list[0], list[2]} {
		if record.State != generations.Failed || record.Error == "" {
			t.Errorf("%+v", record)
		}
	}
	file, record, err := store.File("OLD")
	if err != nil {
		t.Fatal(err)
	}
	data, err := io.ReadAll(file)
	_ = file.Close()
	if err != nil || string(data) != "pixels" || record.Type != "image/png" {
		t.Errorf("file = %q, %s, %v", data, record.Type, err)
	}
	for _, id := range []string{"CUT", "missing", "../OLD"} {
		if _, _, err := store.File(id); !errors.Is(err, generations.ErrNotFound) {
			t.Errorf("File(%q): %v", id, err)
		}
	}
	if got, err := store.Cancel("OLD"); err != nil || got.State != generations.Done {
		t.Errorf("cancel a finished one: %+v, %v", got, err)
	}
	if err := store.Delete("OLD"); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"OLD.json", "OLD.image"} {
		if _, err := os.Stat(filepath.Join(dir, name)); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("%s is still there", name)
		}
	}
	if err := store.Delete("OLD"); !errors.Is(err, generations.ErrNotFound) {
		t.Errorf("delete twice: %v", err)
	}
}

func TestOnePlace(t *testing.T) {
	store := open(t, t.TempDir())
	first, err := store.Reserve()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.Reserve(); !errors.Is(err, generations.ErrBusy) {
		t.Errorf("a second place: %v", err)
	}
	first.Release()
	if _, err := store.Reserve(); err != nil {
		t.Errorf("after a release: %v", err)
	}
}
