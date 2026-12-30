# Styles, looks, and colors

## Styles

| Group | CLI and MCP names |
| --- | --- |
| Characters | `ascii`, `edge-ascii`, `braille`, `half-block`, `full-block`, `word-fill`, `falling-code`, `typewriter` |
| Pixels and lights | `pixel`, `dither`, `led` |
| Print | `halftone`, `cmyk-halftone`, `risograph`, `poster-ink`, `stipple`, `woodcut`, `comic`, `paper-cut` |
| Lines | `engraved`, `scanlines`, `wave-lines`, `spiral`, `flow-lines`, `contour-map`, `concentric-rings` |
| Shapes | `low-poly`, `stained-glass`, `triangles`, `circle-packing`, `hex-mosaic`, `voxel` |
| Craft | `toy-bricks`, `cross-stitch`, `knit`, `fuse-beads`, `mosaic` |
| Drawn | `oil-paint`, `pencil-sketch`, `crosshatch` |

Each style has a default cell density. Set **Detail** in the editor, `--columns` in the CLI, or `options.columns` in MCP to override it. Use ASCII at 228 columns for the former Dense ASCII style. `--style dense` and saved projects still work.

The MCP tool `list_styles` returns every style and effect with its settings, which `--set <effect>.<param>=<value>` changes in the CLI.

Print and geometric styles drew on the [ASCII Magic style gallery](https://www.ascii-magic.com/styles).

## Looks

A look is a style with colors, settings, and effects that go together. Choose one in the editor, or pass its id with `--look` in the CLI or as `recipe` in MCP.

| Look | Id | Style |
| --- | --- | --- |
| Classic ASCII | `a-classic` | `ascii` |
| Green terminal | `a-phosphor` | `ascii` |
| Color block ASCII | `a-colorblocks` | `ascii` |
| Braille cyan | `br-cyan` | `braille` |
| Braille on white | `br-ink` | `braille` |
| Half block color | `h-color` | `half-block` |
| Pixel punctuation | `px-pop` | `pixel` |
| Handheld green | `d-handheld` | `dither` |
| 1-bit desktop | `d-atkinson` | `dither` |
| Dither color | `d-color` | `dither` |
| Sepia dither | `d-sepia` | `dither` |
| LED amber | `led-amber` | `led` |
| LED ice | `led-ice` | `led` |
| Halftone sunshine | `ht-sun` | `halftone` |
| Halftone color | `ht-color` | `halftone` |
| Navy rosette print | `cmyk` | `cmyk-halftone` |
| Risograph | `riso` | `risograph` |
| Orange riso | `riso-sun` | `risograph` |
| Screenprint | `poster-screen` | `poster-ink` |
| Poster sticker | `poster-sticker` | `poster-ink` |
| Stipple gold | `stipple-gold` | `stipple` |
| Woodcut | `wood` | `woodcut` |
| Comic ink | `comic` | `comic` |
| Comic sticker | `comic-sticker` | `comic` |
| Banknote | `engraved-note` | `engraved` |
| Scanline navy | `scan-navy` | `scanlines` |
| Spiral | `spiral-ink` | `spiral` |
| Flow lines | `flow-red` | `flow-lines` |
| Topographic | `contour-topo` | `contour-map` |
| Record rings | `rings-ink` | `concentric-rings` |
| Low poly duotone | `low-duo` | `low-poly` |
| Stained glass | `glass` | `stained-glass` |
| Triangles | `tri-photo` | `triangles` |
| Honeycomb | `hex-photo` | `hex-mosaic` |
| Toy bricks | `bricks` | `toy-bricks` |
| Fuse beads | `beads` | `fuse-beads` |
| Ember beads | `beads-ember` | `fuse-beads` |
| Knit | `knit-color` | `knit` |
| Wool knit | `knit-wool` | `knit` |
| Cross-stitch | `stitch` | `cross-stitch` |
| Tile mosaic | `mosaic-tiles` | `mosaic` |
| Candy cubes | `voxel-candy` | `voxel` |
| Painted over blur | `oil-blur` | `oil-paint` |
| Pencil sketch | `pencil` | `pencil-sketch` |
| Duotone blocks | `block-duo` | `full-block` |
| Thermal camera | `thermal` | `pixel` |
| Pixel sorted | `sorted` | `pixel` |
| Kaleidoscope | `mirrors` | `halftone` |
| Afterimage | `afterimage` | `ascii` |
| Marbled ink | `marbled` | `engraved` |
| Behind fluted glass | `ribbed` | `dither` |
| Light streaks | `anamorphic` | `led` |
| Hologram | `projection` | `ascii` |

## Color modes

- **Palette** (`palette`) maps photo tones to background, ink, and optional accent colors.
- **Photo colors** (`photo`) samples the source colors.
- **Detected palette** (`photo-palette`) limits the artwork to 2–16 colors sampled from the current frame.

## Presets and custom colors

The CLI and MCP presets are `white-on-purple` (the default), `purple-on-white`, `pink-on-white`, `purple-pink-on-white`, `navy`, `soft-blue`, `royal-blue`, and `black`.

Enter a color name or a hex value with or without the leading `#`.

```sh
portraitator render headshot.jpg --style voxel --background white --ink "deep purple" --accent "#FF9292"
```

To use presets of your own in the CLI, pass a JSON file with `--palettes`. The palette file of version 0.4.0 works too. The editor and the MCP server do not read such files: pick the colors in the editor and save them as a look, or pass `background`, `ink`, and `accent` in MCP. `default` names a preset, and the optional `aliases` give colors names.

```json
{
  "default": "brand",
  "presets": {
    "brand": { "label": "Brand", "background": "#FFFFFF", "ink": "midnight", "accent": "#FF9292" }
  },
  "aliases": { "midnight": "#0B1026" }
}
```
