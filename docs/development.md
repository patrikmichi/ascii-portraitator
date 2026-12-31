# Development

## Repository layout

| Path | Contents |
| --- | --- |
| [`web/`](../web/) | The editor, the renderer, and the page the program draws with: TypeScript, React, and WebGL |
| [`web/src/engine/`](../web/src/engine/) and [`web/src/effects/`](../web/src/effects/) | The renderer, and every style, adjustment, and effect |
| [`web/src/looks/`](../web/src/looks/) | Curated looks |
| [`cmd/portraitator/`](../cmd/portraitator/) | Entry point of the program |
| [`internal/`](../internal/) | Command line, MCP server, local server, model folder, fal.ai client, and Chrome control, in Go |
| [`plugins/ascii-portraitator/`](../plugins/ascii-portraitator/) | Plugin manifests and the skill |
| [`.claude/skills/`](../.claude/skills/) and [`.agents/skills/`](../.agents/skills/) | Project skill entry points for Claude Code and Codex |

Styles and effects exist once, in the web app. The program opens the same renderer in Chrome, so the command line, the MCP server, and the editor draw the same picture. There is no script to embed in another website; [version 0.4.0](https://github.com/patrikmichi/ascii-portraitator/releases/tag/v0.4.0) is the last one with `renderer.js`.

## Build

You need Go 1.26 or later, Node.js 24 or later, and pnpm. The web build comes first, because the program contains it.

```sh
pnpm -C web install --frozen-lockfile
pnpm -C web run build
go build ./cmd/portraitator
```

This writes `portraitator`, or `portraitator.exe` on Windows. Put it in a folder on your `PATH`.

To work on the editor, run `pnpm -C web exec vite` and open the address it prints. Folder models and fal.ai need the program and are not offered there. The program offers them over its [local API](api.md).

## Test

CI runs these on Linux, macOS, and Windows. The browser tests and most of the Go tests need Google Chrome.

```sh
pnpm -C web run test
pnpm -C web run build
pnpm -C web run test:browser
go vet ./...
go test ./...
```

Go tests that draw are skipped when Chrome is missing. Set `PORTRAITATOR_REQUIRE_CHROME=1` to make them fail instead.
