package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func connect(t *testing.T, workspace string, env ...string) *mcp.ClientSession {
	t.Helper()
	cmd := exec.Command(binary, "mcp", "--workspace", workspace)
	cmd.Env = append(append(os.Environ(), "FAL_KEY="), env...)
	cmd.Stderr = os.Stderr
	client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "0"}, nil)
	session, err := client.Connect(t.Context(), &mcp.CommandTransport{Command: cmd}, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := session.Close(); err != nil {
			t.Errorf("the server ended badly: %v", err)
		}
	})
	return session
}

type answer struct {
	failed bool
	text   string
	images [][]byte
	about  struct {
		Path          string   `json:"path"`
		Width         int      `json:"width"`
		Height        int      `json:"height"`
		Columns       int      `json:"columns"`
		Lines         int      `json:"lines"`
		PreviewWidth  int      `json:"preview_width"`
		PreviewHeight int      `json:"preview_height"`
		Styles        []string `json:"styles"`
		Preset        string   `json:"preset"`
	}
}

func call(t *testing.T, session *mcp.ClientSession, tool string, arguments map[string]any) answer {
	t.Helper()
	result, err := session.CallTool(t.Context(), &mcp.CallToolParams{Name: tool, Arguments: arguments})
	if err != nil {
		t.Fatal(err)
	}
	got := answer{failed: result.IsError}
	for _, content := range result.Content {
		switch content := content.(type) {
		case *mcp.TextContent:
			got.text += content.Text
		case *mcp.ImageContent:
			got.images = append(got.images, content.Data)
		}
	}
	// Only the drawing tools say what they saved.
	if result.StructuredContent != nil && tool != "list_styles" {
		data, err := json.Marshal(result.StructuredContent)
		if err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(data, &got.about); err != nil {
			t.Fatal(err)
		}
	}
	return got
}

func assertOutput(t *testing.T, got answer, workspace string, width, height int, styles ...string) {
	t.Helper()
	if got.failed {
		t.Fatal(got.text)
	}
	if got.about.Width != width || got.about.Height != height || !slices.Equal(got.about.Styles, styles) {
		t.Fatalf("about = %+v, want %dx%d %v", got.about, width, height, styles)
	}
	if relative, err := filepath.Rel(filepath.Join(workspace, "portraits"), got.about.Path); err != nil || !filepath.IsLocal(relative) {
		t.Fatalf("path %q is not in the portraits folder", got.about.Path)
	}
	if size := readPNG(t, got.about.Path).Bounds().Size(); size != image.Pt(width, height) {
		t.Fatalf("image size %v", size)
	}
}

// refuseBadCalls makes the calls that are refused before anything is drawn.
func refuseBadCalls(t *testing.T, session *mcp.ClientSession) {
	t.Helper()
	for name, refused := range map[string]struct {
		tool      string
		arguments map[string]any
		reason    string
	}{
		"a photo outside":   {"render_portrait", map[string]any{"photo": "../outside.png"}, "within the configured portrait workspace"},
		"six times a style": {"render_grid", map[string]any{"photo": "test photo.png", "styles": []string{"ascii", "ascii", "ascii", "ascii", "ascii", "ascii"}}, "six distinct styles"},
		"too many columns": {"render_portrait", map[string]any{"photo": "test photo.png", "size": 200,
			"options": map[string]any{"columns": 201}}, "cannot exceed the size"},
		"no key color": {"render_portrait", map[string]any{"photo": "test photo.png", "options": map[string]any{"matte": "key"}}, "source background color"},
	} {
		if got := call(t, session, refused.tool, refused.arguments); !got.failed || !strings.Contains(got.text, refused.reason) {
			t.Errorf("%s: failed = %v with %q, want %q", name, got.failed, got.text, refused.reason)
		}
	}
}

// What is refused needs no Chrome.
func TestMCPRefusals(t *testing.T) {
	_, workspace := workspaceWithPhotos(t)
	session := connect(t, workspace)
	tools, err := session.ListTools(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, tool := range tools.Tools {
		if schema, _ := json.Marshal(tool.OutputSchema); tool.Name != "list_styles" && !bytes.Contains(schema, []byte(`"preview_width"`)) {
			t.Errorf("%s does not say what it returns: %s", tool.Name, schema)
		}
	}
	refuseBadCalls(t, session)
	if _, err := os.Stat(filepath.Join(workspace, "portraits")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("refused calls made a portraits folder: %v", err)
	}
}

// The calls a desktop client makes, as the earlier server answered them.
func TestMCPTools(t *testing.T) {
	requireChrome(t)
	_, workspace := workspaceWithPhotos(t)
	session := connect(t, workspace)

	tools, err := session.ListTools(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, tool := range tools.Tools {
		names = append(names, tool.Name)
	}
	slices.Sort(names)
	if want := []string{"list_styles", "render_grid", "render_portrait"}; !slices.Equal(names, want) {
		t.Errorf("tools %v, want %v", names, want)
	}

	refuseBadCalls(t, session)
	if got := call(t, session, "render_portrait", map[string]any{"photo": "test photo.png", "style": "crayon"}); !got.failed ||
		!strings.Contains(got.text, "Unknown style") {
		t.Errorf("an unknown style: %s", got.text)
	}
	if _, err := os.Stat(filepath.Join(workspace, "portraits")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("refused calls made a portraits folder: %v", err)
	}

	portrait := call(t, session, "render_portrait", map[string]any{
		"photo": "test photo.png", "style": "full-block", "size": 240,
		"options": map[string]any{"preset": "white-on-purple", "columns": 42},
	})
	assertOutput(t, portrait, workspace, 240, 240, "full-block")
	if portrait.about.Preset != "white-on-purple" || filepath.Base(portrait.about.Path) != "portrait-full-block.png" {
		t.Errorf("about = %+v", portrait.about)
	}
	if !strings.Contains(portrait.text, `"width":240`) {
		t.Errorf("text = %q", portrait.text)
	}
	if len(portrait.images) != 1 {
		t.Fatalf("%d previews", len(portrait.images))
	}
	if preview, err := png.Decode(bytes.NewReader(portrait.images[0])); err != nil || preview.Bounds().Size() != image.Pt(240, 240) {
		t.Errorf("preview: %v", err)
	}

	flat := call(t, session, "render_portrait", map[string]any{
		"photo": "scene.png", "style": "full-block", "size": 240,
		"options": map[string]any{"matte": "keep", "aspect": "original", "color_mode": "photo", "preview": false},
	})
	assertOutput(t, flat, workspace, 240, 120, "full-block")
	if got := color.NRGBAModel.Convert(readPNG(t, flat.about.Path).At(20, 20)); got != scene {
		t.Errorf("pixel = %v, want %v", got, scene)
	}
	if len(flat.images) != 0 {
		t.Error("a preview that was not asked for")
	}

	styles := []string{"braille", "halftone", "crosshatch", "hex-mosaic", "poster-ink", "scanlines"}
	grid := call(t, session, "render_grid", map[string]any{
		"photo": filepath.Join(workspace, "test photo.png"), "styles": styles,
		"options": map[string]any{"preview": false},
	})
	assertOutput(t, grid, workspace, 4096, 2833, styles...)
	if len(grid.images) != 0 {
		t.Error("a preview that was not asked for")
	}
	if filepath.Dir(grid.about.Path) == filepath.Dir(portrait.about.Path) {
		t.Error("two calls share a folder")
	}

	// Without styles the usual six are drawn, and the preview is scaled down.
	usual := call(t, session, "render_grid", map[string]any{"photo": "test photo.png", "options": nil, "styles": nil})
	assertOutput(t, usual, workspace, 4096, 2833, "ascii", "dither", "voxel", "pixel", "half-block", "full-block")
	if len(usual.images) != 1 {
		t.Fatalf("%d previews", len(usual.images))
	}
	if preview, err := png.Decode(bytes.NewReader(usual.images[0])); err != nil || preview.Bounds().Size() != image.Pt(768, 531) {
		t.Errorf("preview: %v", err)
	}
}

func TestMCPLooksRecipesAndFormats(t *testing.T) {
	requireChrome(t)
	_, workspace := workspaceWithPhotos(t)
	session := connect(t, workspace)

	listed := call(t, session, "list_styles", nil)
	var catalog struct {
		Looks  []struct{ ID, Style string }
		Styles []struct {
			ID, Group string
			Params    []struct{ ID string }
		}
		Post     []struct{ ID string }
		Palettes map[string]any
	}
	if err := json.Unmarshal([]byte(listed.text), &catalog); err != nil || listed.failed {
		t.Fatalf("%v: %s", err, listed.text)
	}
	if len(catalog.Looks) == 0 || len(catalog.Styles) < 40 || len(catalog.Post) == 0 || catalog.Palettes["white-on-purple"] == nil {
		t.Fatalf("%d looks, %d styles, %d effects", len(catalog.Looks), len(catalog.Styles), len(catalog.Post))
	}
	for _, style := range catalog.Styles {
		if style.Group == "" || len(style.Params) == 0 {
			t.Errorf("style %q has no group or settings", style.ID)
		}
	}

	look := catalog.Looks[0]
	got := call(t, session, "render_portrait", map[string]any{"photo": "test photo.png", "size": 240, "recipe": look.ID})
	assertOutput(t, got, workspace, 240, 240, look.Style)
	if got.about.Preset != "" || filepath.Base(got.about.Path) != "portrait-"+look.ID+".png" {
		t.Errorf("about = %+v", got.about)
	}
	recipe := map[string]any{"version": 1, "style": map[string]any{"id": "ascii", "params": map[string]any{"columns": 30}}}
	text := call(t, session, "render_portrait", map[string]any{"photo": "test photo.png", "recipe": recipe, "format": "text"})
	if text.failed {
		t.Fatal(text.text)
	}
	data, err := os.ReadFile(text.about.Path)
	if err != nil {
		t.Fatal(err)
	}
	// ASCII has two rows for every three columns of a square.
	if lines := strings.Split(strings.TrimSuffix(string(data), "\n"), "\n"); len(lines) != 20 || len(lines[0]) != 30 {
		t.Errorf("%d lines of %d characters", len(lines), len(lines[0]))
	}
	if len(text.images) != 1 || !strings.HasSuffix(text.about.Path, "portrait-ascii.txt") {
		t.Fatalf("%d previews, path %s", len(text.images), text.about.Path)
	}
	preview, err := png.Decode(bytes.NewReader(text.images[0]))
	if err != nil {
		t.Fatal(err)
	}
	// The size of the text is in characters, that of the preview in pixels.
	about := text.about
	if about.Columns != 30 || about.Lines != 20 || about.Width != 0 || about.Height != 0 ||
		preview.Bounds().Size() != image.Pt(about.PreviewWidth, about.PreviewHeight) {
		t.Errorf("about = %+v, preview %v", about, preview.Bounds().Size())
	}
	vector := call(t, session, "render_portrait", map[string]any{"photo": "test photo.png", "recipe": recipe, "format": "svg",
		"options": map[string]any{"preview": false}})
	if vector.failed {
		t.Fatal(vector.text)
	}
	if data, err := os.ReadFile(vector.about.Path); err != nil || !bytes.HasPrefix(data, []byte("<svg")) {
		t.Errorf("svg: %v", err)
	}
	if got := call(t, session, "render_portrait", map[string]any{"photo": "test photo.png", "format": "svg"}); !got.failed ||
		!strings.Contains(got.text, "no SVG form") {
		t.Errorf("SVG of dither: %s", got.text)
	}
}

func TestMCPLinks(t *testing.T) {
	requireChrome(t)
	root, workspace := workspaceWithPhotos(t)
	elsewhere := filepath.Join(root, "elsewhere")
	if err := os.Mkdir(elsewhere, 0o755); err != nil {
		t.Fatal(err)
	}
	writePNG(t, filepath.Join(elsewhere, "photo.png"), person())
	// link makes a link to a folder, which Windows allows everyone as a junction.
	link := func(target, name string) {
		t.Helper()
		if runtime.GOOS == "windows" {
			if output, err := exec.Command("cmd", "/c", "mklink", "/J", name, target).CombinedOutput(); err != nil {
				t.Fatalf("%v: %s", err, output)
			}
		} else if err := os.Symlink(target, name); err != nil {
			t.Fatal(err)
		}
	}
	link(elsewhere, filepath.Join(workspace, "away"))
	session := connect(t, workspace)
	arguments := map[string]any{"photo": "away/photo.png", "size": 200}
	if got := call(t, session, "render_portrait", arguments); !got.failed {
		t.Errorf("a photo behind a link out of the workspace was read: %s", got.text)
	}
	arguments = map[string]any{"photo": "test photo.png", "size": 200, "options": map[string]any{"mask": "away/photo.png"}}
	if got := call(t, session, "render_portrait", arguments); !got.failed {
		t.Errorf("a mask behind a link out of the workspace was read: %s", got.text)
	}
	link(elsewhere, filepath.Join(workspace, "portraits"))
	if got := call(t, session, "render_portrait", map[string]any{"photo": "test photo.png", "size": 200}); !got.failed {
		t.Errorf("a result was written outside: %s", got.text)
	}
	if entries, err := os.ReadDir(elsewhere); err != nil || len(entries) != 1 {
		t.Errorf("the folder outside has %d entries, %v", len(entries), err)
	}
}

func TestMCPWithoutChrome(t *testing.T) {
	requireChrome(t)
	_, workspace := workspaceWithPhotos(t)
	session := connect(t, workspace, noChrome(t))
	answer := call(t, session, "render_portrait", map[string]any{"photo": "test photo.png"})
	if !answer.failed || !strings.Contains(answer.text, "install Google Chrome or Chromium") {
		t.Errorf("tool: %v %s", answer.failed, answer.text)
	}
}
