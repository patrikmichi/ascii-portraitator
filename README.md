# ASCII Portraitator

Turn photos into ASCII, pixel, and print-style art. Keep the whole scene or isolate a subject, use the photo's colors or a custom palette, and export a PNG or style grid.

## Get started

- **Browser editor** — With Python 3.12 or 3.13 installed, run the launcher from this checkout on macOS or Windows. Choose a photo and style, then select **Render preview**. [Browser setup and workflow](docs/editor.md)
- **Claude Code or Codex** — Open this checkout, attach a photo, and ask “Use ASCII Portraitator on this photo.” [Install in other projects and ChatGPT](docs/skills.md)
- **Terminal** — Render one file, all styles, or a six-panel grid with the Python CLI. [Installation and commands](docs/cli.md)
- **MCP** — Install the desktop bundle or connect the local stdio server from your client. [Setup and tool examples](docs/mcp.md)

[Download the plugin, standalone skill, or MCP bundle](https://github.com/patrikmichi/ascii-portraitator/releases/latest)

## Documentation

| Guide | What it covers |
| --- | --- |
| [Browser editor](docs/editor.md) | Launchers, automatic masking, crop, projects, grids, exports, and Caddy |
| [Command line](docs/cli.md) | Install Pillow and the optional masking model, then render from a terminal |
| [Styles and palettes](docs/styles-and-palettes.md) | All twelve styles, cell density, photo colors, and the palette registry |
| [Skills and plugins](docs/skills.md) | Claude Code, Codex, and ChatGPT installation |
| [MCP](docs/mcp.md) | Desktop bundle, stdio configuration, tools, and example input |
| [Development](docs/development.md) | Repository layout, website integration, tests, and packaging |

[MIT License](LICENSE)
