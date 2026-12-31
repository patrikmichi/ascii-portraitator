package mcpserver

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/patrikmichi/ascii-portraitator/internal/renderhost"
)

// The options are named as the flags of the command line are, with underscores.
func TestTurnAndPictureOptions(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"photo.png", "behind.png"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(name), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	w, err := openWorkspace(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer w.close()

	const options = `{"rotate": 90, "flip_x": true, "flip_y": true, "straighten": -7.5, "picture": "behind.png", "images": {"sand": "behind.png"}}`
	args := request{Photo: "photo.png"}
	if err := json.Unmarshal([]byte(options), &args.Options); err != nil {
		t.Fatal(err)
	}
	job, err := (&Server{workspace: w}).job(args)
	if err != nil {
		t.Fatal(err)
	}
	if want := (renderhost.Turn{Rotate: 90, FlipX: true, FlipY: true, Straighten: -7.5}); job.Turn != want {
		t.Errorf("turn %+v, want %+v", job.Turn, want)
	}
	if string(job.Picture) != "behind.png" {
		t.Errorf("picture %q", job.Picture)
	}

	if string(job.Images["sand"]) != "behind.png" {
		t.Errorf("images %q", job.Images)
	}

	// A client is told of each of them.
	var given, listed map[string]any
	var schema struct {
		Properties struct {
			Options struct{ Properties map[string]any }
		}
	}
	if err := json.Unmarshal([]byte(options), &given); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(portraitSchema, &schema); err != nil {
		t.Fatal(err)
	}
	listed = schema.Properties.Options.Properties
	for name := range given {
		if listed[name] == nil {
			t.Errorf("the schema has no option %s", name)
		}
	}
}
