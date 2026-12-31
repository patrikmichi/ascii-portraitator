package generations_test

import (
	"errors"
	"io"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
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

// files maps the files of a folder to what they hold, without the lock.
func files(t *testing.T, dir string) map[string]string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	held := map[string]string{}
	for _, entry := range entries {
		if entry.Name() == ".lock" {
			continue
		}
		data, err := os.ReadFile(filepath.Join(dir, entry.Name()))
		if err != nil {
			t.Fatal(err)
		}
		held[entry.Name()] = string(data)
	}
	return held
}

const (
	kept   = "AAAAAAAAAAAAAAAAAAAAAAAAAA"
	orphan = "BBBBBBBBBBBBBBBBBBBBBBBBBB"
)

// A second copy of the app must not touch what the first one is doing.
func TestASecondCopyChangesNothing(t *testing.T) {
	dir := t.TempDir()
	first := open(t, dir)
	// What the first copy has while a generation runs.
	write(t, dir, "RUN.json", `{"id":"RUN","state":"running","created":"2026-01-02T00:00:00Z"}`)
	write(t, dir, "OLD.json", `{"id":"OLD","state":"done","type":"image/png","created":"2026-01-01T00:00:00Z"}`)
	write(t, dir, "OLD.image", "pixels")
	write(t, dir, "new-123", "half")
	write(t, dir, orphan+".image", "pixels")
	before := files(t, dir)

	second := open(t, dir)
	if record, err := second.Get("RUN"); err != nil || record.State != generations.Running {
		t.Errorf("%+v, %v", record, err)
	}
	if file, _, err := second.File("OLD"); err != nil {
		t.Errorf("file: %v", err)
	} else {
		_ = file.Close()
	}
	if _, err := second.Reserve(); !errors.Is(err, generations.ErrElsewhere) {
		t.Errorf("reserve: %v", err)
	}
	if _, err := second.Cancel("RUN"); !errors.Is(err, generations.ErrElsewhere) {
		t.Errorf("cancel: %v", err)
	}
	for _, id := range []string{"RUN", "OLD"} {
		if err := second.Delete(id); !errors.Is(err, generations.ErrElsewhere) {
			t.Errorf("delete %s: %v", id, err)
		}
	}
	if after := files(t, dir); !maps.Equal(after, before) {
		t.Errorf("files = %v", after)
	}

	// It sees what the first copy writes, and takes over when that one is gone.
	write(t, dir, "NEW.json", `{"id":"NEW","state":"done","created":"2026-01-03T00:00:00Z"}`)
	if list := second.List(); len(list) != 3 || list[0].ID != "NEW" {
		t.Errorf("list = %+v", list)
	}
	first.Close()
	if record, err := second.Get("RUN"); err != nil || record.State != generations.Failed || !strings.Contains(record.Error, fal.MayCharge) {
		t.Errorf("%+v, %v", record, err)
	}
	place, err := second.Reserve()
	if err != nil {
		t.Fatal(err)
	}
	place.Release()
}

func TestLeftoversAreRemoved(t *testing.T) {
	dir := t.TempDir()
	write(t, dir, kept+".json", "junk")
	write(t, dir, kept+".image", "pixels")
	write(t, dir, orphan+".image", "pixels")
	write(t, dir, "new-123", "half")
	// Not names that the store writes.
	for _, name := range []string{"new-", "new-notes.txt", "holiday.image", "CCCC.image", "notes"} {
		write(t, dir, name, "mine")
	}
	open(t, dir)
	want := []string{kept + ".image", kept + ".json", "CCCC.image", "holiday.image", "new-", "new-notes.txt", "notes"}
	slices.Sort(want)
	if got := slices.Sorted(maps.Keys(files(t, dir))); !slices.Equal(got, want) {
		t.Errorf("files = %v", got)
	}
}

func TestNothingStartsInAClosedStore(t *testing.T) {
	client := fal.New(func() (string, error) { return "a-key", nil })
	store, err := generations.Open(t.TempDir(), client, nil)
	if err != nil {
		t.Fatal(err)
	}
	job, err := client.Prepare(t.Context(), fal.ImageRequest{Endpoint: "someone/custom", Prompt: "a hat"})
	if err != nil {
		t.Fatal(err)
	}
	place, err := store.Reserve()
	if err != nil {
		t.Fatal(err)
	}
	store.Close()
	if _, err := place.Start(job, fal.Price{}); !errors.Is(err, generations.ErrClosed) {
		t.Errorf("start: %v", err)
	}
	if len(store.List()) != 0 {
		t.Error("a generation was recorded")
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
	open(t, dir).Close()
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
