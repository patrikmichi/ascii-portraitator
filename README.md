# ASCII Portraitator

Turn a photo or an entire scene into ASCII art using twelve glyph, pixel, geometric, and print styles. Keep the photo colors, extract a palette, or apply your own. Render locally in the browser, from the command line, or through MCP.

## Use from a checkout

Open this repository in Claude Code or Codex. Both tools have a project skill that leads to the bundled renderer. Attach a portrait and enter:

> Use ASCII Portraitator on my attached photo. Ask me which style and palette to use.

When you're happy with the result, ask for a different style, all styles, a higher resolution, or editable glyph text.

## Install for other projects

### Claude Code

Run these commands from the repository root. In Windows PowerShell, pass `(Get-Location).Path` as the marketplace path. Once the repository is hosted, replace the local path with its `OWNER/REPOSITORY` to install directly from GitHub. Restart Claude Code or run `/reload-plugins` in an open session. [Claude Code marketplace installation](https://code.claude.com/docs/en/plugins/create-marketplace)

```sh
claude plugin marketplace add "$(pwd)"
claude plugin install ascii-portraitator@ascii-portraitator-tools
```

For a one-session preview, run `claude --plugin-dir ./plugins/ascii-portraitator`. The plugin skill is `/ascii-portraitator:ascii-portraitator`.

### Codex

Open this repository in the ChatGPT desktop app and install **ASCII Portraitator** from the repository marketplace in **Plugins**. Restart the app if you've just added the checkout. The project skill is also available directly from `.agents/skills`. For personal installation across projects, add the plugin folder to your personal marketplace. [Codex local installation](https://developers.openai.com/plugins/build/plugins#install-a-local-plugin-manually)


From the Codex CLI, register the checkout as a marketplace and install the plugin:

```sh
codex plugin marketplace add "$(pwd)"
codex plugin add ascii-portraitator@ascii-portraitator-tools
```

In Windows PowerShell, use `(Get-Location).Path` for the marketplace path.

### ChatGPT

If your workspace supports custom plugin uploads, use `ascii-portraitator-plugin.zip` under **Plugins → Add ZIP file** on the web or through the workspace admin upload. If you have **Skills → Add → Upload from your computer**, use `ascii-portraitator-skill.zip`. Run the skill in a chat with code execution and access to the attached photo. For complex backgrounds, supply a transparent cutout or aligned mask if the chat environment can't set up the optional local masking model. [ChatGPT plugins](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt) · [ChatGPT skill uploads](https://help.openai.com/en/articles/20001066-skills-in-chatgpt)

Download the plugin ZIP, standalone skill ZIP, and desktop MCP bundle from [GitHub Releases](https://github.com/patrikmichi/ascii-portraitator/releases/latest), or build them with `python package.py`. Local builds appear in `dist/`.

## Connect Portraitator to other workflows

Open the **`ascii-portraitator.mcpb`** file in Claude Desktop or another MCPB client that supports the uv runtime. In the extension settings, select the folder that holds your photos. The server reads images in that folder and saves each result in its `portraits` subfolder. On the first person mask, the renderer downloads the selected model and runs it locally. [Claude Desktop extension installation](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop)

The local server offers two tools.

| Tool | Output |
|---|---|
| `render_portrait` | One PNG in a selected style, size, and aspect ratio |
| `render_grid` | One 4096 × 2833 PNG with six selected styles |

Both tools take a path within the configured workspace and return the full-resolution path, dimensions, and an optional inline preview. Set `options.preview` to `false` when you only need the file. Set `options.columns` to override the style’s cell density. Use `options.matte: "keep"` to include the whole photo, `options.aspect: "original"` to preserve its proportions, and `options.color_mode: "photo"` to use its colors. For quantized colors, set `options.color_mode` to `"photo-palette"` and choose a `palette_size` from 2 to 16.

For example, pass the following arguments to `render_portrait`.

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

For Claude Code or Codex, run the relevant command from a checkout. Replace `/path/to/photos` with an existing folder.

```sh
claude mcp add --transport stdio ascii-portraitator -- uv run --locked --extra masking --project "$PWD/mcp" python \
  "$PWD/plugins/ascii-portraitator/skills/ascii-portraitator/scripts/mcp_server.py" --workspace /path/to/photos

codex mcp add ascii-portraitator -- uv run --locked --extra masking --project "$PWD/mcp" python \
  "$PWD/plugins/ascii-portraitator/skills/ascii-portraitator/scripts/mcp_server.py" --workspace /path/to/photos
```

In another MCP client, use `uv` as the stdio command and pass the arguments after it from either example. Use absolute paths to the project, Python script, and workspace.

## Render from a terminal or browser

Open the [bundled skill directory](plugins/ascii-portraitator/skills/ascii-portraitator) first. Use `py -3` on Windows if Python is installed under that command.

```sh
python -m pip install -r requirements.txt
python scripts/render.py headshot.jpg --style dither --preset white-on-purple
```

For an automatically masked room background, install the optional CPU backend and select the higher-quality model.

```sh
python -m pip install -r requirements-masking.txt
python scripts/render.py headshot.jpg --style all --preset purple-on-white --matte person --model isnet-general-use
python scripts/render.py headshot.jpg --grid --preset white-on-purple --matte person --model isnet-general-use
```

## Launch the editor

Install Python 3.12 or 3.13, then double-click **Launch ASCII Portraitator.command** on macOS or **Launch ASCII Portraitator.cmd** on Windows. The launcher installs the optional masking dependencies and opens the editor. Keep the launcher running while using automatic background removal. The model downloads on the first person mask. Photos stay on your device.

For manual setup, run the following from the [bundled skill directory](plugins/ascii-portraitator/skills/ascii-portraitator).

```sh
python -m pip install -r requirements-masking.txt
python scripts/serve.py
```

Open [the local editor](http://127.0.0.1:8765). You can also open `assets/renderer.html` directly for browser-only rendering, enter a custom palette or use the photo colors, and connect the helper when you need person detection.

### Use the workspace

1. **Source** accepts a photo or a drag and drop. Keep the whole scene by default, or turn on **Remove background** to detect the person. Use **Adjust crop** to set the aspect ratio and zoom. Erase, Restore, and Undo are available with background removal enabled. A locked crop applies to every style.
2. **Styles** offers a single preview or a grid of any selected styles. Use **Select all**, then **Preview grid** for one contact sheet, or **Generate individually** for one downloadable PNG per style. **Cell density** defaults to what works for each style and can be set to 24–320 columns.
3. **Color** offers preset and custom palettes, **Photo colors** to retain the scene’s local colors, or **Detected palette** to limit the art to swatches sampled from the current frame.
4. **Export PNG** or **Export grid** in the top bar uses **2K**, **4K**, or **Original** on the output’s longest edge. With both aspect and resolution set to **Original**, the exported single image matches the photo’s dimensions. **Project** saves and reopens the working photo, mask, crop, and settings in a `.portraitator` file.

For the former Dense ASCII style, select ASCII at 228 columns. Existing `--style dense` commands and saved projects still work.

### Open a stable local URL with Caddy

With the Python helper running on port 8765, run `caddy run --config Caddyfile --adapter caddyfile` from the repository root. Open [ascii-portraitator.localhost:8787](http://ascii-portraitator.localhost:8787/). The shipped Caddy configuration listens only on loopback. [Install Caddy](https://caddyserver.com/docs/install)

## New styles

| Style | Rendering |
|---|---|
| Braille dots | Eight-dot cells with Unicode text export |
| Halftone dots | Variable-size dots sampled from the portrait |
| Crosshatch | Layered diagonal strokes that build tone |
| Hex mosaic | Staggered hexagonal tiles |
| Poster ink | Flat ink tones mapped to the selected palette |
| Scanline bands | Rows with tone-dependent stroke widths |

Print and geometric ideas drew on the [ASCII Magic style gallery](https://www.ascii-magic.com/styles).

[Palette registry](plugins/ascii-portraitator/skills/ascii-portraitator/palettes.yaml) · [Commands and website integration](plugins/ascii-portraitator/skills/ascii-portraitator/references/usage.md)

## Project layout

- `plugins/ascii-portraitator/` holds both plugin manifests and the self-contained skill.
- The Python CLI calls modules for palette loading, masking and framing, and drawing.
- The JavaScript Canvas renderer lives in `scripts/renderer.js`. The workspace, styling, palette controls, mask editor, contact sheet, project handling, and toast component live in `assets/`. The editor uses plain JavaScript with local Lucide icons and works without a frontend build.
- Both renderers read the same editable `palettes.yaml`.
- `mcp/` holds the desktop bundle manifest and locked server dependencies.
- Project entry points live in `.claude/skills/` and `.agents/skills/`.

Run `uv run --locked --project mcp python -m unittest discover -s tests` from the repository root. CI checks the renderer and MCP server on Ubuntu, macOS, and Windows, and runs an isolated Chrome workspace smoke test on Linux.

With the local helper running, run `node tests/browser-smoke.mjs` to check the editor with a generated test image. Set `CHROME_BIN` if Chrome is installed at a different path, or `PORTRAITATOR_TEST_URL` to test through Caddy. To exercise automatic masking and undo, set `PORTRAITATOR_TEST_PHOTO` to a local portrait and run the helper with the masking dependencies. Set `PORTRAITATOR_TEST_ARTIFACTS` to keep screenshots and the generated grid in a directory of your choice.

## License

ASCII Portraitator is available under the [MIT License](LICENSE).
