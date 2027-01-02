package renderhost

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
)

const (
	// MinSize and MaxSize bound the longest edge of an export.
	MinSize = 200
	MaxSize = 8192

	// DefaultModel is the cutout model that comes with the app.
	DefaultModel = "modnet"
	falPrefix    = "fal:"
	folderPrefix = "folder:"
)

// Format is what a job writes for each style.
type Format string

const (
	PNG  Format = "png"
	SVG  Format = "svg"
	Text Format = "text"
)

// Extension is the file name extension of the format.
func (f Format) Extension() string {
	if f == Text {
		return "txt"
	}
	return string(f)
}

// Setting is one "<effect>.<param>=<value>" change of a recipe.
type Setting struct {
	Effect string `json:"effect"`
	Param  string `json:"param"`
	Value  string `json:"value"`
}

// Turn sets the photo upright before it is cropped: quarter turns clockwise,
// then mirrored, then straightened, clockwise.
type Turn struct {
	Rotate     int     `json:"rotate,omitempty"`
	FlipX      bool    `json:"flipX,omitempty"`
	FlipY      bool    `json:"flipY,omitempty"`
	Straighten float64 `json:"straighten,omitempty"`
}

// Job is one photo to draw. Zero values leave a choice to the app.
type Job struct {
	Photo []byte `json:"-"`
	// Mask is a white on black picture of the size of the photo.
	Mask []byte `json:"-"`
	// Picture is put behind the subject, whatever the recipe has there.
	Picture []byte `json:"-"`
	// Images are the pictures that the image nodes of a graph name.
	Images map[string][]byte `json:"-"`
	Turn   Turn              `json:"turn,omitzero"`

	// Recipe is a JSON recipe, or the id of a look as a JSON string.
	Recipe json.RawMessage `json:"recipe,omitempty"`
	// Style is a style id, or "all" for every style.
	Style      string    `json:"style,omitempty"`
	Preset     string    `json:"preset,omitempty"`
	Background string    `json:"background,omitempty"`
	Ink        string    `json:"ink,omitempty"`
	Accent     string    `json:"accent,omitempty"`
	ColorMode  string    `json:"colorMode,omitempty"`
	Columns    *int      `json:"columns,omitempty"`
	Sets       []Setting `json:"sets,omitempty"`
	// PaletteSize is the number of colors detected in "photo-palette" mode.
	PaletteSize *int `json:"paletteSize,omitempty"`
	// Palettes is a palette file that stands in for the built-in palettes.
	Palettes json.RawMessage `json:"palettes,omitempty"`

	Matte     string   `json:"matte,omitempty"`
	Key       string   `json:"key,omitempty"`
	Tolerance *float64 `json:"tolerance,omitempty"`
	Padding   *float64 `json:"padding,omitempty"`
	Aspect    string   `json:"aspect,omitempty"`
	// Model is "", DefaultModel, a model folder id or "fal:<endpoint>".
	Model     string `json:"model,omitempty"`
	FalOutput string `json:"falOutput,omitempty"`

	Size   int    `json:"size"`
	Format Format `json:"format"`
	// Text also writes text, for the styles that have it.
	Text bool `json:"text,omitempty"`
	// Preview also draws a PNG beside SVG or text.
	Preview bool `json:"preview,omitempty"`
	// Grid draws these styles side by side in one PNG; empty means the usual six.
	Grid *[]string `json:"grid,omitempty"`
}

// Names of the cutout models of version 0.4.0, which callers may still pass.
var formerModels = []string{"u2netp", "isnet-general-use"}

// InvalidJobError is a job that is refused for what it asks.
type InvalidJobError struct{ problem string }

func (e *InvalidJobError) Error() string { return e.problem }

func invalid(format string, args ...any) error {
	return &InvalidJobError{fmt.Sprintf(format, args...)}
}

// check refuses what can be told without the app, so that a mistake does not
// wait for Chrome to start. It returns the job as the page takes it.
func (j Job) check() (Job, error) {
	if len(j.Photo) == 0 {
		return j, invalid("the photo is empty")
	}
	if j.Format == "" {
		j.Format = PNG
	}
	if j.Size < MinSize || j.Size > MaxSize {
		return j, invalid("the size must be %d to %d", MinSize, MaxSize)
	}
	if j.Columns != nil && *j.Columns > j.Size {
		return j, invalid("the number of columns cannot exceed the size in pixels")
	}
	if j.PaletteSize != nil && (*j.PaletteSize < 2 || *j.PaletteSize > 16) {
		return j, invalid("the palette size must be 2 to 16")
	}
	if j.Padding != nil && !(*j.Padding >= 0 && *j.Padding <= 0.3) {
		return j, invalid("the padding must be 0 to 0.30")
	}
	if j.Tolerance != nil && !(*j.Tolerance >= 1 && *j.Tolerance <= 150) {
		return j, invalid("the tolerance must be 1 to 150")
	}
	if !slices.Contains([]int{0, 90, 180, 270}, j.Turn.Rotate) {
		return j, invalid("the rotation must be 0, 90, 180 or 270")
	}
	if !(j.Turn.Straighten >= -45 && j.Turn.Straighten <= 45) {
		return j, invalid("the straightening must be -45 to 45 degrees")
	}
	for _, field := range []struct {
		name, value string
		allowed     []string
	}{
		{"format", string(j.Format), []string{"png", "svg", "text"}},
		{"matte", j.Matte, []string{"", "auto", "alpha", "key", "person", "keep"}},
		{"aspect", j.Aspect, []string{"", "original", "1:1", "4:5", "3:2", "16:9", "9:16"}},
		{"color mode", j.ColorMode, []string{"", "palette", "photo", "photo-palette"}},
		{"fal output", j.FalOutput, []string{"", "cutout", "mask"}},
	} {
		if !slices.Contains(field.allowed, field.value) {
			return j, invalid("the %s must be one of %s", field.name, strings.TrimPrefix(strings.Join(field.allowed, ", "), ", "))
		}
	}
	if j.Grid != nil {
		if j.Format != PNG || j.Text || j.Style != "" {
			return j, invalid("a grid is one PNG: it takes no style, format or text")
		}
		if *j.Grid == nil {
			j.Grid = &[]string{}
		}
		if styles := *j.Grid; len(styles) != 0 {
			seen := map[string]bool{}
			for _, style := range styles {
				seen[style] = true
			}
			if len(styles) != 6 || len(seen) != 6 {
				return j, invalid("choose six distinct styles")
			}
		}
	}
	switch {
	case slices.Contains(formerModels, j.Model):
		j.Model = ""
	case j.Model != "" && j.Model != DefaultModel && !strings.HasPrefix(j.Model, falPrefix) && !strings.HasPrefix(j.Model, folderPrefix):
		j.Model = folderPrefix + j.Model
	}
	return j, nil
}

func (j Job) usesFal() bool { return strings.HasPrefix(j.Model, falPrefix) }
