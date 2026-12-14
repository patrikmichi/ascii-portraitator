# Styles and palettes

## Style directory

| Style | CLI and MCP name | Rendering |
| --- | --- | --- |
| ASCII | `ascii` | Characters build tone through their shapes and density |
| Retro dither | `dither` | Ordered square cells create print-like tonal patterns |
| Voxel cubes | `voxel` | Shaded cube faces give cells depth |
| Pixel punctuation | `pixel` | Chunky square cells carry punctuation marks |
| Half-block glyphs | `half-block` | Each character can represent two vertical color samples |
| Full-block glyphs | `full-block` | Solid block characters represent sampled tones |
| Braille dots | `braille` | Eight-dot cells with Unicode text export |
| Halftone dots | `halftone` | Variable-size dots sampled from the image |
| Crosshatch | `crosshatch` | Layered diagonal strokes build tone |
| Hex mosaic | `hex-mosaic` | Staggered hexagonal tiles |
| Poster ink | `poster-ink` | Flat ink tones mapped to a limited set of colors |
| Scanline bands | `scanlines` | Rows with tone-dependent stroke widths |

Each style has a default cell density. Set **Cell density** in the editor, `--columns` in the CLI, or `options.columns` in MCP to override it. Use ASCII at 228 columns for the former Dense ASCII style. Existing `--style dense` commands and saved projects still work.

Print and geometric styles drew on the [ASCII Magic style gallery](https://www.ascii-magic.com/styles).

## Color modes

- **Preset palette** maps photo tones to background, ink, and optional accent colors.
- **Photo colors** samples the source colors. Keep the source background and select **Original** aspect ratio to render the full scene.
- **Detected palette** limits the artwork to colors sampled from the current frame. The CLI and MCP support 2–16 swatches.

## Presets and custom colors

The shared [palette registry](../plugins/ascii-portraitator/skills/ascii-portraitator/palettes.yaml) contains White on purple, Purple on white, Pink on white, Purple and pink on white, Cool white on navy, Navy on soft blue, Cool white on royal blue, and Cool white on black.

The registry uses JSON-compatible YAML. Each preset has a key, a display `label`, a `background`, an `ink`, and an optional `accent`. The `default` key names a preset. The optional `aliases` mapping gives colors names such as `deep purple`.

Enter a color name or a hex value with or without the leading `#`. In the browser, use **Custom palette**. In the CLI, pass values directly or select another registry with `--palettes`.

```sh
python scripts/render.py headshot.jpg --style voxel --background white --ink "deep purple" --accent "#FF9292"
```
