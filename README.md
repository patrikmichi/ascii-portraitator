# ASCII Portraitator

Turn photos into ASCII, pixel, print, and line-style art. Keep the whole scene or cut out a person, use the photo's colors or your own, and export PNG, JPG, WebP, SVG, text, or a grid of styles. Photos stay on your device unless you choose a fal.ai cutout model.

## Get started

One program holds the editor, the command line, and the MCP server. [Build it](docs/development.md#build), and have Google Chrome or Chromium installed.

- **Editor** — Run `portraitator`. It opens in your browser, and every change shows at once. [Editor guide](docs/editor.md)
- **Terminal** — `portraitator render headshot.jpg --style dither` draws one file, all styles, or a six-panel grid. [Commands](docs/cli.md)
- **Claude Code or Codex** — Open this checkout, attach a photo, and ask “Use ASCII Portraitator on this photo.” [Skill and plugin installation](docs/skills.md)
- **MCP** — Connect `portraitator mcp` to your client. [Setup and tool examples](docs/mcp.md)

[Version 0.4.0](https://github.com/patrikmichi/ascii-portraitator/releases/tag/v0.4.0) is the last one written in Python. Stay on it for ChatGPT, where this program cannot run.

## Documentation

| Guide | What it covers |
| --- | --- |
| [Editor](docs/editor.md) | Looks, settings, cutout, crop, layers, text, projects, and export |
| [Command line](docs/cli.md) | Rendering, cutouts, your own models, fal.ai, looks, and recipes |
| [Styles, looks, and colors](docs/styles-and-palettes.md) | All 40 styles, the looks, color modes, and palettes |
| [Skills and plugins](docs/skills.md) | Claude Code and Codex installation |
| [MCP](docs/mcp.md) | Client configuration, tools, and example input |
| [Development](docs/development.md) | Repository layout, build, and tests |

[MIT License](LICENSE)
