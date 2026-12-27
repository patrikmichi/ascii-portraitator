package mcpserver

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// The workspace is the directory that was opened, not whatever has its path later.
func TestReplacedWorkspace(t *testing.T) {
	root := t.TempDir()
	dir, moved := filepath.Join(root, "workspace"), filepath.Join(root, "moved")
	put := func(dir, name, content string) {
		t.Helper()
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	put(dir, "photo", "authorized")
	w, err := openWorkspace(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer w.close()
	saved := func() {
		t.Helper()
		path, err := w.save("result", []byte("drawn"))
		if err != nil {
			t.Fatal(err)
		}
		if data, err := os.ReadFile(path); err != nil || string(data) != "drawn" {
			t.Errorf("the reported path %s: %q, %v", path, data, err)
		}
	}
	saved()
	err = os.Rename(dir, moved)
	// Windows does not let another directory take the path of one that is open.
	if runtime.GOOS == "windows" {
		if err == nil {
			t.Error("the workspace was not held open")
		}
		saved()
		return
	}
	if err != nil {
		t.Fatal(err)
	}
	refused := func() {
		t.Helper()
		if path, err := w.save("result", []byte("drawn")); err != errMoved {
			t.Errorf("saved as %q, %v", path, err)
		}
		if _, err := (&Server{workspace: w}).job(request{Photo: "photo"}); err != errMoved {
			t.Errorf("a job was taken: %v", err)
		}
	}
	refused()
	put(dir, "photo", "replacement")
	put(dir, "other", "replacement")
	refused()

	for _, name := range []string{"photo", filepath.Join(w.dir, "photo")} {
		if data, err := w.read(name); err != nil || string(data) != "authorized" {
			t.Errorf("read %s: %q, %v", name, data, err)
		}
	}
	if data, err := w.read("other"); err == nil {
		t.Errorf("read a file of another directory: %q", data)
	}
	// Only the result saved before the move is there.
	if found, _ := filepath.Glob(filepath.Join(moved, "portraits", "*", "*")); len(found) != 1 {
		t.Errorf("files in the opened directory: %v", found)
	}
	if _, err := os.Stat(filepath.Join(dir, "portraits")); !os.IsNotExist(err) {
		t.Errorf("the replacement was written to: %v", err)
	}
}
