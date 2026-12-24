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
)

// workspace is the folder that files are read from and written to. Every file is
// reached through os.Root, which follows no link out of it.
type workspace struct{ dir string }

func openWorkspace(dir string) (workspace, error) {
	absolute, err := filepath.Abs(dir)
	if err != nil {
		return workspace{}, err
	}
	resolved, err := filepath.EvalSymlinks(absolute)
	if err != nil {
		return workspace{}, fmt.Errorf("open the workspace: %w", err)
	}
	return workspace{resolved}, nil
}

// within returns the path of name below the workspace once its links are
// followed. A relative name starts at the workspace.
func (w workspace) within(name string) (string, bool) {
	if !filepath.IsAbs(name) {
		name = filepath.Join(w.dir, name)
	}
	resolved, err := filepath.EvalSymlinks(name)
	if err != nil {
		return "", false
	}
	relative, err := filepath.Rel(w.dir, resolved)
	return relative, err == nil && filepath.IsLocal(relative)
}

func (w workspace) read(name string) ([]byte, error) {
	relative, ok := w.within(name)
	if !ok {
		return nil, errOutside
	}
	root, err := os.OpenRoot(w.dir)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	// Opening a pipe would wait for a writer.
	if info, err := root.Stat(relative); err != nil || !info.Mode().IsRegular() {
		return nil, errOutside
	}
	data, err := root.ReadFile(relative)
	if err != nil {
		return nil, errOutside
	}
	return data, nil
}

// save writes data as portraits/render-<random>/<name> and returns its path.
// The file appears complete or not at all.
func (w workspace) save(name string, data []byte) (path string, err error) {
	root, err := os.OpenRoot(w.dir)
	if err != nil {
		return "", err
	}
	defer root.Close()
	if err := root.Mkdir("portraits", 0o755); err != nil && !errors.Is(err, fs.ErrExist) {
		return "", errOutput
	}
	output, ok := w.within("portraits")
	if !ok {
		return "", errOutput
	}
	run := filepath.Join(output, "render-"+strings.ToLower(rand.Text()[:10]))
	if err := root.Mkdir(run, 0o755); err != nil {
		return "", err
	}
	file := filepath.Join(run, name)
	defer func() {
		if err != nil {
			_ = root.RemoveAll(run) // the write error says what went wrong
		}
	}()
	temporary := file + ".tmp"
	if err := root.WriteFile(temporary, data, 0o644); err != nil {
		return "", err
	}
	if err := root.Rename(temporary, file); err != nil {
		return "", err
	}
	return filepath.Join(w.dir, file), nil
}
