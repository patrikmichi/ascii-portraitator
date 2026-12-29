package renderhost

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func TestJobCheck(t *testing.T) {
	valid := func() Job { return Job{Photo: []byte("x"), Size: 2000} }
	number := func(value int) *int { return &value }
	real := func(value float64) *float64 { return &value }
	styles := func(ids ...string) *[]string { return &ids }

	for name, change := range map[string]func(*Job){
		"no photo":          func(j *Job) { j.Photo = nil },
		"small":             func(j *Job) { j.Size = 199 },
		"large":             func(j *Job) { j.Size = 8193 },
		"columns":           func(j *Job) { j.Size, j.Columns = 200, number(201) },
		"palette size":      func(j *Job) { j.PaletteSize = number(17) },
		"padding":           func(j *Job) { j.Padding = real(0.31) },
		"tolerance":         func(j *Job) { j.Tolerance = real(0) },
		"format":            func(j *Job) { j.Format = "jpeg" },
		"matte":             func(j *Job) { j.Matte = "magic" },
		"aspect":            func(j *Job) { j.Aspect = "2:1" },
		"color mode":        func(j *Job) { j.ColorMode = "sepia" },
		"fal output":        func(j *Job) { j.FalOutput = "video" },
		"six times one":     func(j *Job) { j.Grid = styles("ascii", "ascii", "ascii", "ascii", "ascii", "ascii") },
		"five styles":       func(j *Job) { j.Grid = styles("a", "b", "c", "d", "e") },
		"a grid of SVG":     func(j *Job) { j.Grid, j.Format = styles(), SVG },
		"a grid with style": func(j *Job) { j.Grid, j.Style = styles(), "ascii" },
		"a third of a turn": func(j *Job) { j.Turn.Rotate = 45 },
		"straighten":        func(j *Job) { j.Turn.Straighten = -45.5 },
	} {
		job := valid()
		change(&job)
		var refused *InvalidJobError
		if _, err := job.check(); !errors.As(err, &refused) {
			t.Errorf("%s: error = %v, want a refused job", name, err)
		}
	}

	// The page takes a missing list, or null, as no grid at all.
	job := valid()
	var none []string
	job.Grid = &none
	checked, err := job.check()
	if encoded, _ := json.Marshal(checked); err != nil || !strings.Contains(string(encoded), `"grid":[]`) {
		t.Errorf("a grid of the usual styles is sent as %s, %v", encoded, err)
	}

	for given, want := range map[string]string{
		"": "", "modnet": "modnet", "u2netp": "", "isnet-general-use": "",
		"mine": "folder:mine", "folder:mine": "folder:mine", "fal:fal-ai/birefnet/v2": "fal:fal-ai/birefnet/v2",
	} {
		job := valid()
		job.Model = given
		checked, err := job.check()
		if err != nil || checked.Model != want || checked.Format != PNG {
			t.Errorf("model %q: %q, format %q, %v; want %q", given, checked.Model, checked.Format, err, want)
		}
		if checked.usesFal() != (given == "fal:fal-ai/birefnet/v2") {
			t.Errorf("model %q: uses fal.ai = %v", given, checked.usesFal())
		}
	}
}
