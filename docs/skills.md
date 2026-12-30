# Skills and plugins

## Use the skill from this checkout

The skill runs the `portraitator` program. [Build it](development.md#build) and put it on your `PATH` first.

Open this repository in Claude Code or Codex, attach a photo, and ask:

> Use ASCII Portraitator on my attached photo. Ask me which style and palette to use.

You can also ask to keep the whole scene, use the photo's colors, compare styles in a grid, or export editable glyph text.

## Install for other projects

### Claude Code

Run these commands from the repository root. In Windows PowerShell, use `(Get-Location).Path` for the marketplace path. To register the public repository directly, use `patrikmichi/ascii-portraitator` in place of the local path. Restart Claude Code or run `/reload-plugins` in an open session. [Claude Code marketplace installation](https://code.claude.com/docs/en/plugins/create-marketplace)

```sh
claude plugin marketplace add "$(pwd)"
claude plugin install ascii-portraitator@ascii-portraitator-tools
```

For a one-session preview, run `claude --plugin-dir ./plugins/ascii-portraitator`. The plugin skill is `/ascii-portraitator:ascii-portraitator`.

### Codex

Open this repository in the ChatGPT desktop app and install **ASCII Portraitator** from the repository marketplace in **Plugins**. Restart the app if you've just added the checkout. The project skill is available directly from `.agents/skills`. To install the plugin across projects, add the plugin folder to your personal marketplace. [Codex local installation](https://developers.openai.com/plugins/build/plugins#install-a-local-plugin-manually)

From the repository root, you can also register the checkout with the Codex CLI. In Windows PowerShell, use `(Get-Location).Path` for the marketplace path.

```sh
codex plugin marketplace add "$(pwd)"
codex plugin add ascii-portraitator@ascii-portraitator-tools
```

### ChatGPT

The skill needs the `portraitator` program and Chrome, which a ChatGPT chat cannot be expected to have. Use the plugin or skill ZIP of [version 0.4.0](https://github.com/patrikmichi/ascii-portraitator/releases/tag/v0.4.0) there, which draws with Python.

For local tool calls from Claude Desktop, Claude Code, Codex, or another MCP client, see the [MCP guide](mcp.md).
