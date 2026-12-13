# ASCII Portraitator

Turn a photo into a reusable portrait by sampling the original face, hair, and expression. Choose ASCII, dense ASCII, retro dither, voxel cubes, pixel punctuation, half-block glyphs, or full-block glyphs. Export a square PNG with a preset or custom palette. The default is 2000 × 2000.

## Use from a checkout

Open this repository in Claude Code or Codex. Both tools have a project skill that leads to the bundled renderer. Attach a portrait and enter:

> Use ASCII Portraitator on my attached photo. Ask me which style and palette to use.

When you're happy with the result, ask for a different style, all seven styles, a higher resolution, or editable glyph text.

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

Download the plugin and standalone skill ZIPs from [GitHub Releases](https://github.com/patrikmichi/ascii-portraitator/releases/latest), or build them with `python package.py`. Local builds appear in `dist/`.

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

[Palette registry](plugins/ascii-portraitator/skills/ascii-portraitator/palettes.yaml) · [Commands and website integration](plugins/ascii-portraitator/skills/ascii-portraitator/references/usage.md)

## Project layout

- `plugins/ascii-portraitator/` holds both plugin manifests and the self-contained skill.
- The Python CLI calls modules for palette loading, masking and framing, and drawing.
- The JavaScript renderer has a Canvas API. The browser controls live separately in `assets/`.
- Both renderers read the same editable `palettes.yaml`.
- Project entry points live in `.claude/skills/` and `.agents/skills/`.

Run `python -m unittest discover -s tests` from the repository root after installing the base requirements. The CI workflow runs the Python checks and JavaScript syntax checks on Ubuntu, macOS, and Windows. Test images are generated by the tests. Keep team photos and rendered exports outside the repository.

## License

ASCII Portraitator is available under the [MIT License](LICENSE).
