# Model Context Protocol

## Connect over stdio

[Build the program](development.md#build) and put it on your `PATH`. Then run the command for your client. Replace `/path/to/photos` with an existing folder.

```sh
claude mcp add --transport stdio ascii-portraitator -- portraitator mcp --workspace /path/to/photos

codex mcp add ascii-portraitator -- portraitator mcp --workspace /path/to/photos
```

For other clients, use `portraitator` as the stdio command with the arguments `mcp --workspace /path/to/photos`. Give the full path to the program if the client does not use your `PATH`. The server draws with Google Chrome or Chromium, which has to be installed.

The server reads images within the workspace and saves each result in its `portraits/` subfolder.

The desktop bundle of version 0.4.0 contains the earlier Python server. It stays available with [that release](https://github.com/patrikmichi/ascii-portraitator/releases/tag/v0.4.0).

## Tools

| Tool | Output |
| --- | --- |
| `render_portrait` | One PNG, SVG, or text file in a selected style, size, and aspect ratio |
| `render_grid` | One 4096 × 2833 PNG with six selected styles |
| `list_styles` | The looks, the styles with their settings, the effects, palettes, and fonts |

Both drawing tools take a photo path within the workspace. They return the saved path, dimensions, and an optional inline preview. Set `options.preview` to `false` when you only need the file. Set `options.columns` to override the style's cell density. `recipe` takes a recipe or the id of a look to start from. A [merged recipe](cli.md#merged-pictures) or a [graph of nodes](cli.md#graphs-of-nodes) is drawn as it is, without `style` or the color and column options; `options.images` gives a graph its pictures by name.

To render an entire photo with its proportions and colors, pass these arguments to `render_portrait`.

```json
{
  "photo": "team/event.jpg",
  "style": "pixel",
  "size": 2000,
  "options": {
    "matte": "keep",
    "aspect": "original",
    "color_mode": "photo",
    "columns": 144
  }
}
```

For fewer colors, set `options.color_mode` to `"photo-palette"` and choose `options.palette_size` from 2 to 16. For a comparison grid, pass six distinct style names in the desired order. [Styles, looks, and colors](styles-and-palettes.md)

A photo leaves this computer only when `options.model` names a `fal:` model. [Cutout models](cli.md#use-another-cutout-model)
