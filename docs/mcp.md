# Model Context Protocol

## Install the desktop bundle

Download **`ascii-portraitator.mcpb`** and open it in Claude Desktop or another MCPB client that supports the uv runtime. In the extension settings, select the folder that holds your photos. The server reads images within that folder and saves each result in its `portraits/` subfolder. On the first person mask, it downloads the selected model and runs it locally. [Release downloads](https://github.com/patrikmichi/ascii-portraitator/releases/latest) · [Claude Desktop extension installation](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop)

## Connect over stdio

With `uv` installed, run the command for your client from the repository root. Replace `/path/to/photos` with an existing folder. In PowerShell, use `(Get-Location).Path` for the repository path and enter each command on a single line.

```sh
claude mcp add --transport stdio ascii-portraitator -- uv run --locked --extra masking --project "$PWD/mcp" python \
  "$PWD/plugins/ascii-portraitator/skills/ascii-portraitator/scripts/mcp_server.py" --workspace /path/to/photos

codex mcp add ascii-portraitator -- uv run --locked --extra masking --project "$PWD/mcp" python \
  "$PWD/plugins/ascii-portraitator/skills/ascii-portraitator/scripts/mcp_server.py" --workspace /path/to/photos
```

For other clients, use `uv` as the stdio command and pass the arguments after it from either example. Use absolute paths to the project, Python script, and workspace.

## Tools

| Tool | Output |
| --- | --- |
| `render_portrait` | One PNG in a selected style, size, and aspect ratio |
| `render_grid` | One 4096 × 2833 PNG with six selected styles |

Both tools take a photo path within the configured workspace. They return the saved path, dimensions, and an optional inline preview. Set `options.preview` to `false` when you only need the file. Set `options.columns` to override the style's cell density.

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

For fewer colors, set `options.color_mode` to `"photo-palette"` and choose `options.palette_size` from 2 to 16. For a comparison grid, pass six distinct style names in the desired order. [Style names and palette options](styles-and-palettes.md)
