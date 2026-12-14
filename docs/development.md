# Development

## Repository layout

| Path | Contents |
| --- | --- |
| [`.claude/skills/`](../.claude/skills/) and [`.agents/skills/`](../.agents/skills/) | Project skill entry points for Claude Code and Codex |
| [`plugins/ascii-portraitator/`](../plugins/ascii-portraitator/) | Plugin manifests and the self-contained skill |
| [`scripts/`](../plugins/ascii-portraitator/skills/ascii-portraitator/scripts/) | Python CLI, rendering and masking modules, local helper, MCP server, and JavaScript Canvas renderer |
| [`assets/`](../plugins/ascii-portraitator/skills/ascii-portraitator/assets/) | Browser workspace, palette controls, mask editor, contact sheet, project handling, and toast component |
| [`mcp/`](../mcp/) | Desktop bundle manifest and locked server dependencies |
| [`tests/`](../tests/) | Renderer, MCP, and browser smoke tests |

The editor uses plain JavaScript with local Lucide icons and works without a frontend build. The Python and JavaScript renderers use the same [palette registry](../plugins/ascii-portraitator/skills/ascii-portraitator/palettes.yaml).

## Embed the renderer

Load [`scripts/renderer.js`](../plugins/ascii-portraitator/skills/ascii-portraitator/scripts/renderer.js) on your site. For preset palettes, call `PortraitRenderer.configure(registry)` with the parsed palette registry. Then call `PortraitRenderer.render(imageData, canvas, options)` with an `ImageData` sampled at up to about 960 pixels on the longest edge.

Options include `style`, `preset`, `size`, `aspect`, `background`, `ink`, `accent`, `colorMode`, `paletteSize`, `matte`, `key`, `tolerance`, `padding`, and `columns`.

## Test

Run the renderer and MCP tests from the repository root. CI runs these checks on Linux, macOS, and Windows, with an isolated Chrome workspace smoke test on Linux.

```sh
uv run --locked --project mcp python -m unittest discover -s tests
```

With the [local helper running](editor.md), run the browser smoke test.

```sh
node tests/browser-smoke.mjs
```

| Environment variable | Purpose |
| --- | --- |
| `CHROME_BIN` | Path to Chrome when it is installed outside the default location |
| `PORTRAITATOR_TEST_URL` | Test another editor URL, such as the Caddy endpoint |
| `PORTRAITATOR_TEST_PHOTO` | Local portrait to exercise automatic masking and undo with the masking dependencies installed |
| `PORTRAITATOR_TEST_ARTIFACTS` | Directory to retain screenshots and the generated grid |

## Package

From the repository root, run `python package.py`. The plugin ZIP, standalone skill ZIP, and desktop MCP bundle appear in `dist/`. The standalone skill includes its own [usage guide](../plugins/ascii-portraitator/skills/ascii-portraitator/references/usage.md) so it can be used after extraction.
