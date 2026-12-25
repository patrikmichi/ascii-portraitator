package mcpserver

import (
	"crypto/rand"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

var (
	errOutside = errors.New("Choose an existing image file within the configured portrait workspace.")
	errOutput  = errors.New("The portraits folder must be inside the configured workspace.")
	errMoved   = errors.New("The workspace folder was moved or replaced. Reconnect to use the folder that is there now.")
)

// workspace is the folder that files are read from and written to. It stays the
// directory that was opened, even when another takes its path, and os.Root
// follows no link out of it.
type workspace struct {
	dir  string
	root *os.Root
}

func openWorkspace(dir string) (workspace, error) {
	absolute, err := filepath.Abs(dir)
	if err != nil {
		return workspace{}, err
	}
	resolved, err := filepath.EvalSymlinks(absolute)
	if err != nil {
		return workspace{}, fmt.Errorf("open the workspace: %w", err)
	}
	root, err := os.OpenRoot(resolved)
	if err != nil {
		return workspace{}, fmt.Errorf("open the workspace: %w", err)
	}
	return workspace{resolved, root}, nil
}

func (w workspace) close() {
	_ = w.root.Close() // nothing was written through this handle
}

// current refuses once the path of the workspace no longer leads to the opened
// directory, so that no path under it can be reported.
func (w workspace) current() error {
	named, err := os.Stat(w.dir)
	if err != nil {
		return errMoved
	}
	if opened, err := w.root.Stat("."); err != nil || !os.SameFile(named, opened) {
		return errMoved
	}
	return nil
}

// find returns the path of name below the workspace and what is there. A
// relative name starts at the workspace.
func (w workspace) find(name string) (string, fs.FileInfo, bool) {
	path := name
	if !filepath.IsAbs(path) {
		path = filepath.Join(w.dir, path)
	}
	if relative, err := filepath.Rel(w.dir, path); err == nil {
		if info, err := w.root.Stat(relative); err == nil {
			return relative, info, true
		}
	}
	// os.Root refuses a link that names its target from the top of the file
	// system, and a workspace may be named through one. Following the links
	// first finds a name below the workspace, which is still opened through it.
	resolved, err := filepath.EvalSymlinks(path)
	if err != nil {
		return "", nil, false
	}
	relative, err := filepath.Rel(w.dir, resolved)
	if err != nil || !filepath.IsLocal(relative) {
		return "", nil, false
	}
	info, err := w.root.Stat(relative)
	return relative, info, err == nil
}

func (w workspace) read(name string) ([]byte, error) {
	relative, info, ok := w.find(name)
	// Opening a pipe would wait for a writer.
	if !ok || !info.Mode().IsRegular() {
		return nil, errOutside
	}
	data, err := w.root.ReadFile(relative)
	if err != nil {
		return nil, errOutside
	}
	return data, nil
}

// save writes data as portraits/render-<random>/<name> and returns its path.
// The file appears complete or not at all.
func (w workspace) save(name string, data []byte) (path string, err error) {
	if err := w.current(); err != nil {
		return "", err
	}
	if err := w.root.Mkdir("portraits", 0o755); err != nil && !errors.Is(err, fs.ErrExist) {
		return "", errOutput
	}
	output, _, ok := w.find("portraits")
	if !ok {
		return "", errOutput
	}
	run := filepath.Join(output, "render-"+strings.ToLower(rand.Text()[:10]))
	if err := w.root.Mkdir(run, 0o755); err != nil {
		return "", err
	}
	file := filepath.Join(run, name)
	defer func() {
		if err != nil {
			_ = w.root.RemoveAll(run) // the write error says what went wrong
		}
	}()
	temporary := file + ".tmp"
	if err := w.root.WriteFile(temporary, data, 0o644); err != nil {
		return "", err
	}
	if err := w.root.Rename(temporary, file); err != nil {
		return "", err
	}
	// It may have been moved while the file was written.
	if err := w.current(); err != nil {
		return "", err
	}
	return filepath.Join(w.dir, file), nil
}
