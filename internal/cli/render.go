package cli

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/spf13/cobra"
	"github.com/spf13/pflag"

	"github.com/patrikmichi/ascii-portraitator/internal/renderhost"
)

// drawing holds the flags that render and grid share.
type drawing struct {
	preset, palettes, background, ink, accent string
	aspect, colorMode, matte, mask, key       string
	model, falOutput, recipe, look, out       string
	paletteSize, columns                      int
	tolerance, padding                        float64
	picture                                   string
	turn                                      renderhost.Turn
	sets, gridStyles, images                  []string
}

func (d *drawing) flags(flags *pflag.FlagSet) {
	flags.StringVar(&d.preset, "preset", "", "palette preset (default white-on-purple)")
	flags.StringVar(&d.palettes, "palettes", "", "palette file in place of the built-in palettes")
	flags.StringVar(&d.background, "background", "", "background color")
	flags.StringVar(&d.ink, "ink", "", "ink color")
	flags.StringVar(&d.accent, "accent", "", "accent color")
	flags.StringVar(&d.colorMode, "color-mode", "palette", "palette, photo or photo-palette")
	flags.IntVar(&d.paletteSize, "palette-size", 8, "colors detected in photo-palette mode, 2 to 16")
	flags.IntVar(&d.columns, "columns", 0, "cells in a row, 24 to 320 (default depends on the style)")
	flags.StringVar(&d.aspect, "aspect", "", "original, 1:1, 4:5, 3:2, 16:9 or 9:16 (default a square around the subject)")
	flags.StringVar(&d.matte, "matte", "auto", "how the background is removed: auto, alpha, key, person or keep")
	flags.StringVar(&d.mask, "mask", "", "mask of the size of the photo, white subject on black")
	flags.StringVar(&d.key, "key", "", "screen color of the photo's background to remove")
	flags.Float64Var(&d.tolerance, "tolerance", 55, "how far from the screen color still counts, 1 to 150")
	flags.Float64Var(&d.padding, "padding", 0.045, "space around the subject, 0 to 0.30")
	flags.StringVar(&d.model, "model", "", "cutout model: modnet, the id of a model in the folder, or fal:<endpoint>, which sends the photo to fal.ai (default modnet)")
	flags.StringVar(&d.falOutput, "fal-output", "cutout", "what a custom fal.ai endpoint returns: cutout or mask")
	flags.StringVar(&d.look, "look", "", "id of a curated look to start from")
	flags.StringVar(&d.recipe, "recipe", "", "recipe file, or the id of a look, to start from")
	flags.StringArrayVar(&d.sets, "set", nil, "change one setting, as <effect>.<param>=<value>; can be repeated")
	flags.IntVar(&d.turn.Rotate, "rotate", 0, "turn the photo clockwise by 90, 180 or 270 degrees")
	flags.BoolVar(&d.turn.FlipX, "flip-x", false, "mirror the photo left to right")
	flags.BoolVar(&d.turn.FlipY, "flip-y", false, "mirror the photo top to bottom")
	flags.Float64Var(&d.turn.Straighten, "straighten", 0, "degrees to straighten the photo by, -45 to 45, clockwise")
	flags.StringVar(&d.picture, "picture", "", "PNG, JPEG or WebP picture to put behind the subject")
	flags.StringArrayVar(&d.images, "image", nil, "picture for the image nodes of a graph, as <name>=<file>; can be repeated")
	flags.StringVar(&d.out, "out", "portraits", "folder for the results")
}

// recipeJSON reads the recipe of --recipe or --look as the job takes it: the
// recipe itself, or the id of a look as a string.
func (d *drawing) recipeJSON() (json.RawMessage, error) {
	if d.look != "" && d.recipe != "" {
		return nil, usagef("--look and --recipe cannot be combined")
	}
	id := d.look
	if d.recipe != "" {
		data, err := os.ReadFile(d.recipe)
		switch {
		case err == nil:
			if !json.Valid(data) {
				return nil, fmt.Errorf("%s is not a JSON recipe", d.recipe)
			}
			return data, nil
		case !os.IsNotExist(err) || strings.ContainsAny(d.recipe, `./\`):
			return nil, err
		}
		id = d.recipe
	}
	if id == "" {
		return nil, nil
	}
	return json.Marshal(id)
}

// job fills in what the flags say. A flag that was not given is left to the app,
// so that it does not override a look or a recipe.
func (d *drawing) job(cmd *cobra.Command, photo string) (renderhost.Job, error) {
	job := renderhost.Job{
		Preset: d.preset, Background: d.background, Ink: d.ink, Accent: d.accent,
		Matte: d.matte, Key: d.key, Aspect: d.aspect, Model: d.model, FalOutput: d.falOutput,
		Tolerance: &d.tolerance, Padding: &d.padding, Turn: d.turn,
	}
	changed := cmd.Flags().Changed
	if changed("color-mode") {
		job.ColorMode = d.colorMode
	}
	if changed("palette-size") {
		job.PaletteSize = &d.paletteSize
	}
	if changed("columns") {
		job.Columns = &d.columns
	}
	for _, set := range d.sets {
		name, value, found := strings.Cut(set, "=")
		effect, param, dotted := strings.Cut(name, ".")
		if !found || !dotted || effect == "" || param == "" {
			return job, usagef("--set takes <effect>.<param>=<value>, not %q", set)
		}
		job.Sets = append(job.Sets, renderhost.Setting{Effect: effect, Param: param, Value: value})
	}
	var err error
	if job.Recipe, err = d.recipeJSON(); err != nil {
		return job, err
	}
	if d.palettes != "" {
		data, err := os.ReadFile(d.palettes)
		if err != nil {
			return job, err
		}
		if !json.Valid(data) {
			return job, fmt.Errorf("%s is not a palette file", d.palettes)
		}
		job.Palettes = data
	}
	for _, image := range d.images {
		name, path, found := strings.Cut(image, "=")
		if !found || name == "" || path == "" {
			return job, usagef("--image takes <name>=<file>, not %q", image)
		}
		if job.Images == nil {
			job.Images = map[string][]byte{}
		}
		if job.Images[name], err = os.ReadFile(path); err != nil {
			return job, err
		}
	}
	if job.Photo, err = os.ReadFile(photo); err != nil {
		return job, err
	}
	if d.mask != "" {
		if job.Mask, err = os.ReadFile(d.mask); err != nil {
			return job, err
		}
	}
	if d.picture != "" {
		if job.Picture, err = os.ReadFile(d.picture); err != nil {
			return job, err
		}
	}
	return job, nil
}

// draw renders the job and writes its files as <photo>-<name>.<extension>.
func (d *drawing) draw(cmd *cobra.Command, photo string, job renderhost.Job) error {
	host, err := newHost()
	if err != nil {
		return err
	}
	defer host.Close()

	fmt.Fprintf(cmd.ErrOrStderr(), "drawing %s\n", photo)
	result, err := host.Render(cmd.Context(), job)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(d.out, 0o755); err != nil {
		return err
	}
	base := filepath.Base(photo)
	stem := strings.TrimSuffix(base, filepath.Ext(base))
	for _, file := range result.Files {
		path := filepath.Join(d.out, stem+"-"+file.Name+"."+file.Format.Extension())
		if err := os.WriteFile(path, file.Data, 0o644); err != nil {
			return err
		}
		// Text that comes beside an image is not announced.
		if file.Format == job.Format || job.Format == "" && file.Format == renderhost.PNG {
			fmt.Fprintln(cmd.OutOrStdout(), path)
		}
	}
	if result.Notice != "" {
		fmt.Fprintln(cmd.ErrOrStderr(), result.Notice)
	}
	fmt.Fprintf(cmd.ErrOrStderr(), "drawn in %v by %s\n", result.Duration.Round(time.Millisecond), result.Renderer)
	return nil
}

func newRender() *cobra.Command {
	var d drawing
	var style, format string
	var size int
	var text, grid bool
	cmd := &cobra.Command{
		Use:   "render <photo>",
		Short: "Draw a portrait of a photo as PNG, SVG or text",
		Args:  exactly(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			changed := cmd.Flags().Changed
			switch {
			case grid && (changed("style") || changed("size") || text || changed("format")):
				return usagef("--grid makes one PNG of a fixed size: it cannot be combined with --style, --size, --text or --format")
			case !grid && changed("grid-styles"):
				return usagef("--grid-styles needs --grid")
			}
			job, err := d.job(cmd, args[0])
			if err != nil {
				return err
			}
			job.Size, job.Format, job.Text = size, renderhost.Format(format), text
			if changed("style") {
				job.Style = style
			}
			if grid {
				job.Grid = &d.gridStyles
			}
			return d.draw(cmd, args[0], job)
		},
	}
	d.flags(cmd.Flags())
	cmd.Flags().StringVar(&style, "style", "dither", "style id, or all for every style")
	cmd.Flags().StringVar(&format, "format", "png", "png, svg or text")
	cmd.Flags().IntVar(&size, "size", 2000, "longest edge in pixels, 200 to 8192")
	cmd.Flags().BoolVar(&text, "text", false, "also write text, for the styles made of characters")
	cmd.Flags().BoolVar(&grid, "grid", false, "draw six styles in one 4096 by 2833 PNG")
	cmd.Flags().StringSliceVar(&d.gridStyles, "grid-styles", nil, "six styles in the order of the panels, separated by commas")
	return cmd
}

func newGrid() *cobra.Command {
	var d drawing
	cmd := &cobra.Command{
		Use:   "grid <photo>",
		Short: "Draw six styles of a photo in one 4096 by 2833 PNG",
		Args:  exactly(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			job, err := d.job(cmd, args[0])
			if err != nil {
				return err
			}
			// The page draws each panel at its own size; this is only the limit of the columns.
			job.Size, job.Grid = renderhost.MaxSize, &d.gridStyles
			return d.draw(cmd, args[0], job)
		},
	}
	d.flags(cmd.Flags())
	cmd.Flags().StringSliceVar(&d.gridStyles, "styles", nil, "six styles in the order of the panels, separated by commas")
	return cmd
}
