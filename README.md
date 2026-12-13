# ASCII Portraitator

Turn a photo into a reusable portrait by sampling the original face, hair, and expression. Choose from thirteen ASCII, block, geometric, and print styles. Export a square PNG with a preset or custom palette. The default is 2000 × 2000.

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
| `render_portrait` | One square PNG in a selected style |
| `render_grid` | One 4096 × 2833 PNG with six selected styles |

Both tools take a path within the configured workspace, support preset and custom palettes, and return the full-resolution path, dimensions, and an optional inline preview. Set `options.preview` to `false` when the workflow only needs the file. Set `options.columns` to override the style's cell density.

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

Install Python 3.12 or 3.13, then double-click **Launch ASCII Portraitator.command** on macOS or **Launch ASCII Portraitator.cmd** on Windows from the repository root or the extracted skill folder. The launcher installs the masking dependencies on the first run, starts the local helper, and opens the editor. Keep the launcher window running while using automatic masking. The editor displays **Automatic masking ready** when the helper responds.

The equivalent command from the skill directory is `python scripts/launch.py`. For manual setup, run:

```sh
python -m pip install -r requirements-masking.txt
python scripts/serve.py
```

Open [ASCII Portraitator](http://127.0.0.1:8765) or open `assets/renderer.html` directly. Both can detect the person automatically while the local server is running. The first person mask downloads the same model the CLI uses for its higher-quality cutouts. Photos stay on this device.

Use **Project → Save project** to keep an editable photo, mask, palette, and framing in a single `.portraitator` file. **Open saved project** restores those edits, along with style, size, and grid selections. The file includes the editor's working copy of the photo.

Use **3 × 2 style grid** to pick six styles and preview them with one shared cutout, crop, and palette. **Save 4K PNG** exports the entire 4096 × 2833 grid.

Use **Cell density** to control how many characters or tiles fit across the image. Keep the style default, or adjust the slider from 24 to 320 columns. The manual setting applies to each grid tile and is saved with the project. The terminal equivalent is `--columns`.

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
- The JavaScript renderer has a Canvas API. The browser controls live separately in `assets/`.
- Both renderers read the same editable `palettes.yaml`.
- `mcp/` holds the desktop bundle manifest and locked server dependencies.
- Project entry points live in `.claude/skills/` and `.agents/skills/`.

Run `python -m unittest discover -s tests` from the repository root after installing the base requirements. The CI workflow runs the Python checks and JavaScript syntax checks on Ubuntu, macOS, and Windows. Test images are generated by the tests. Keep team photos and rendered exports outside the repository.

## License

ASCII Portraitator is available under the [MIT License](LICENSE).
