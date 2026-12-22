// Package webui holds the built web app.
package webui

import (
	"embed"
	"io/fs"
)

// The folder is committed with only .gitkeep in it, so the binary builds before
// a web build does.
//
//go:embed all:dist
var dist embed.FS

// Files returns the web build, with index.html at its root.
func Files() fs.FS {
	files, err := fs.Sub(dist, "dist")
	if err != nil {
		panic(err) // the path is a constant that go:embed guarantees
	}
	return files
}
