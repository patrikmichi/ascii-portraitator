// Package mcpserver offers the renderer as tools of the Model Context Protocol.
package mcpserver

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	"image/png"
	"runtime/debug"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"golang.org/x/image/draw"

	"github.com/patrikmichi/ascii-portraitator/internal/renderhost"
)

// The longest edge of the preview in a tool result.
const previewSide = 768

// Server answers one client. Photos and results stay inside its workspace.
type Server struct {
	workspace workspace
	host      *renderhost.Host
	mcp       *mcp.Server
}

// New returns a server that draws with host. The caller closes the host.
func New(dir string, host *renderhost.Host) (*Server, error) {
	w, err := openWorkspace(dir)
	if err != nil {
		return nil, err
	}
	version := "devel"
	if build, ok := debug.ReadBuildInfo(); ok && build.Main.Version != "" {
		version = build.Main.Version
	}
	s := &Server{
		workspace: w,
		host:      host,
		mcp:       mcp.NewServer(&mcp.Implementation{Name: "ASCII Portraitator", Version: version}, nil),
	}
	mcp.AddTool(s.mcp, &mcp.Tool{
		Name:         "render_portrait",
		Description:  "Save a portrait in the chosen style and aspect ratio as PNG, SVG or text.",
		InputSchema:  portraitSchema,
		OutputSchema: outputSchema,
	}, s.portrait)
	mcp.AddTool(s.mcp, &mcp.Tool{
		Name:         "render_grid",
		Description:  "Save one 4096 by 2833 PNG with six styles in the specified order.",
		InputSchema:  gridSchema,
		OutputSchema: outputSchema,
	}, s.grid)
	mcp.AddTool(s.mcp, &mcp.Tool{
		Name:        "list_styles",
		Description: "List the curated looks, the styles with their settings, the post effects, palettes and fonts.",
		InputSchema: emptySchema,
	}, s.list)
	return s, nil
}

// Run serves standard input and output until the client leaves or ctx is done,
// and then lets go of the workspace.
func (s *Server) Run(ctx context.Context) error {
	defer s.workspace.close()
	err := s.mcp.Run(ctx, &mcp.StdioTransport{})
	if errors.Is(err, context.Canceled) {
		return nil
	}
	return err
}

type options struct {
	Preset      string   `json:"preset"`
	Background  string   `json:"background"`
	Ink         string   `json:"ink"`
	Accent      string   `json:"accent"`
	Matte       string   `json:"matte"`
	Mask        string   `json:"mask"`
	Key         string   `json:"key"`
	Model       string   `json:"model"`
	FalOutput   string   `json:"fal_output"`
	Padding     *float64 `json:"padding"`
	Columns     *int     `json:"columns"`
	Aspect      string   `json:"aspect"`
	ColorMode   string   `json:"color_mode"`
	PaletteSize *int     `json:"palette_size"`
	Rotate      int      `json:"rotate"`
	FlipX       bool     `json:"flip_x"`
	FlipY       bool     `json:"flip_y"`
	Straighten  float64  `json:"straighten"`
	Picture     string   `json:"picture"`
	// Images are paths of the pictures that the image nodes of a graph name.
	Images  map[string]string `json:"images"`
	Preview *bool             `json:"preview"`
}

type request struct {
	Photo   string          `json:"photo"`
	Options options         `json:"options"`
	Recipe  json.RawMessage `json:"recipe"`
	Format  string          `json:"format"`
}

type portraitRequest struct {
	request
	Style string `json:"style"`
	Size  int    `json:"size"`
}

type gridRequest struct {
	request
	Styles []string `json:"styles"`
}

type metadata struct {
	Path          string   `json:"path"`
	Width         int      `json:"width,omitempty"`
	Height        int      `json:"height,omitempty"`
	Columns       int      `json:"columns,omitempty"`
	Lines         int      `json:"lines,omitempty"`
	PreviewWidth  int      `json:"preview_width,omitempty"`
	PreviewHeight int      `json:"preview_height,omitempty"`
	Styles        []string `json:"styles"`
	// Preset is empty when the colors come from the recipe or look.
	Preset string `json:"preset"`
}

func (s *Server) job(args request) (renderhost.Job, error) {
	o := args.Options
	job := renderhost.Job{
		Preset: o.Preset, Background: o.Background, Ink: o.Ink, Accent: o.Accent,
		ColorMode: o.ColorMode, PaletteSize: o.PaletteSize, Columns: o.Columns,
		Matte: o.Matte, Key: o.Key, Aspect: o.Aspect, Padding: o.Padding,
		Model: o.Model, FalOutput: o.FalOutput,
		Turn:   renderhost.Turn{Rotate: o.Rotate, FlipX: o.FlipX, FlipY: o.FlipY, Straighten: o.Straighten},
		Format: renderhost.Format(args.Format), Preview: o.Preview == nil || *o.Preview,
	}
	if len(args.Recipe) > 0 && string(args.Recipe) != "null" {
		job.Recipe = args.Recipe
	}
	if o.Matte == "key" && o.Key == "" {
		return job, errors.New("A source background color is required for the key matte.")
	}
	// Nothing is drawn, or paid for, that could not be saved.
	if err := s.workspace.current(); err != nil {
		return job, err
	}
	var err error
	if job.Photo, err = s.workspace.read(args.Photo); err != nil {
		return job, err
	}
	if o.Mask != "" {
		if job.Mask, err = s.workspace.read(o.Mask); err != nil {
			return job, err
		}
	}
	if o.Picture != "" {
		if job.Picture, err = s.workspace.read(o.Picture); err != nil {
			return job, err
		}
	}
	for name, path := range o.Images {
		if job.Images == nil {
			job.Images = map[string][]byte{}
		}
		if job.Images[name], err = s.workspace.read(path); err != nil {
			return job, err
		}
	}
	return job, nil
}

func preset(args request) string {
	if args.Options.Preset != "" {
		return args.Options.Preset
	}
	if len(args.Recipe) > 0 && string(args.Recipe) != "null" {
		return ""
	}
	return "white-on-purple"
}

func (s *Server) portrait(ctx context.Context, _ *mcp.CallToolRequest, args portraitRequest) (*mcp.CallToolResult, any, error) {
	job, err := s.job(args.request)
	if err != nil {
		return nil, nil, err
	}
	job.Style, job.Size = args.Style, args.Size
	if job.Size == 0 {
		job.Size = 2000
	}
	if job.Style == "all" {
		return nil, nil, errors.New("Choose one style.")
	}
	return s.draw(ctx, job, preset(args.request), "portrait-", nil)
}

func (s *Server) grid(ctx context.Context, _ *mcp.CallToolRequest, args gridRequest) (*mcp.CallToolResult, any, error) {
	styles := args.Styles
	if len(styles) == 0 {
		styles = []string{"ascii", "dither", "voxel", "pixel", "half-block", "full-block"}
	}
	job, err := s.job(args.request)
	if err != nil {
		return nil, nil, err
	}
	job.Grid, job.Size = &styles, renderhost.MaxSize
	return s.draw(ctx, job, preset(args.request), "portrait-", styles)
}

// draw renders the job, saves its output and describes it. styles names the
// panels of a grid.
func (s *Server) draw(ctx context.Context, job renderhost.Job, preset, prefix string, styles []string) (*mcp.CallToolResult, any, error) {
	result, err := s.host.Render(ctx, job)
	if err != nil {
		return nil, nil, err
	}
	var main, picture *renderhost.File
	format := job.Format
	if format == "" {
		format = renderhost.PNG
	}
	for i, file := range result.Files {
		if file.Format == format {
			main = &result.Files[i]
		}
		if file.Format == renderhost.PNG {
			picture = &result.Files[i]
		}
	}
	if main == nil {
		return nil, nil, errors.New("The page sent no output.")
	}
	if styles == nil {
		styles = []string{main.Style}
	}
	about := metadata{
		Width: main.Width, Height: main.Height, Columns: main.Columns, Lines: main.Lines,
		Styles: styles, Preset: preset,
	}
	var content []mcp.Content
	if job.Preview && picture != nil {
		small, size, err := thumbnail(picture.Data)
		if err != nil {
			return nil, nil, err
		}
		if main.Format == renderhost.Text {
			about.PreviewWidth, about.PreviewHeight = size.X, size.Y
		}
		content = append(content, &mcp.ImageContent{MIMEType: "image/png", Data: small})
	}
	if about.Path, err = s.workspace.save(prefix+main.Name+"."+main.Format.Extension(), main.Data); err != nil {
		return nil, nil, err
	}
	text, err := json.Marshal(about)
	if err != nil {
		return nil, nil, err
	}
	content = append([]mcp.Content{&mcp.TextContent{Text: string(text)}}, content...)
	if result.Notice != "" {
		content = append(content, &mcp.TextContent{Text: result.Notice})
	}
	return &mcp.CallToolResult{Content: content}, about, nil
}

// thumbnail returns the image, scaled down to the size of a preview, and the
// pixels it then has.
func thumbnail(data []byte) ([]byte, image.Point, error) {
	full, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, image.Point{}, err
	}
	size := full.Bounds().Size()
	longest := max(size.X, size.Y)
	if longest <= previewSide {
		return data, size, nil
	}
	small := image.NewNRGBA(image.Rect(0, 0,
		max(1, (size.X*previewSide+longest/2)/longest), max(1, (size.Y*previewSide+longest/2)/longest)))
	draw.CatmullRom.Scale(small, small.Bounds(), full, full.Bounds(), draw.Src, nil)
	var encoded bytes.Buffer
	if err := png.Encode(&encoded, small); err != nil {
		return nil, image.Point{}, err
	}
	return encoded.Bytes(), small.Bounds().Size(), nil
}

func (s *Server) list(ctx context.Context, _ *mcp.CallToolRequest, _ struct{}) (*mcp.CallToolResult, any, error) {
	catalog, err := s.host.Describe(ctx)
	if err != nil {
		return nil, nil, err
	}
	return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: string(catalog)}}}, catalog, nil
}
