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
	err = os.Rename(dir, moved)
	// Windows does not let another directory take the path of one that is open.
	if runtime.GOOS == "windows" {
		if err == nil {
			t.Error("the workspace was not held open")
		}
		return
	}
	if err != nil {
		t.Fatal(err)
	}
	put(dir, "photo", "replacement")
	put(dir, "other", "replacement")

	for _, name := range []string{"photo", filepath.Join(w.dir, "photo")} {
		if data, err := w.read(name); err != nil || string(data) != "authorized" {
			t.Errorf("read %s: %q, %v", name, data, err)
		}
	}
	if data, err := w.read("other"); err == nil {
		t.Errorf("read a file of another directory: %q", data)
	}
	if _, err := w.save("result", []byte("drawn")); err != nil {
		t.Fatal(err)
	}
	if found, _ := filepath.Glob(filepath.Join(moved, "portraits", "*", "result")); len(found) != 1 {
		t.Errorf("results in the opened directory: %v", found)
	}
	if _, err := os.Stat(filepath.Join(dir, "portraits")); !os.IsNotExist(err) {
		t.Errorf("the replacement was written to: %v", err)
	}
}
