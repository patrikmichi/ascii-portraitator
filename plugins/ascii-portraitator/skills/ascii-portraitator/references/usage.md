# Usage

## Set up

The program is one file with the editor inside. It draws with Google Chrome or Chromium, which has to be installed; nothing is downloaded for it.

Build it from a checkout of [the repository](https://github.com/patrikmichi/ascii-portraitator) with Go 1.26 or later, Node.js 24 or later, and pnpm. The web build comes first, because the program contains it.

```sh
pnpm -C web install --frozen-lockfile
pnpm -C web run build
go build ./cmd/portraitator
```

Put the resulting `portraitator` (`portraitator.exe` on Windows) in a folder on your `PATH`.

## Render

```sh
portraitator render headshot.jpg --style dither --preset white-on-purple
portraitator render headshot.jpg --look riso
portraitator render headshot.jpg --style all --preset purple-on-white --out portraits
portraitator render headshot.jpg --style pixel --matte person
portraitator render headshot.png --style half-block --matte key --key "deep purple" --text
portraitator render headshot.jpg --mask headshot-mask.png --style braille --size 4096
portraitator grid headshot.jpg --styles braille,halftone,crosshatch,hex-mosaic,poster-ink,scanlines
```

In an aligned mask, white keeps the subject and black removes the backdrop. `--columns` sets the density, `--padding` the space around the subject, and `--size` the longest edge, up to 8192 pixels. `portraitator render --help` lists every option.

## Styles

| Group | Styles |
| --- | --- |
| Characters | `ascii`, `edge-ascii`, `braille`, `half-block`, `full-block`, `word-fill`, `falling-code`, `typewriter` |
| Pixels and lights | `pixel`, `dither`, `led` |
| Print | `halftone`, `cmyk-halftone`, `risograph`, `poster-ink`, `stipple`, `woodcut`, `comic`, `paper-cut` |
| Lines | `engraved`, `scanlines`, `wave-lines`, `spiral`, `flow-lines`, `contour-map`, `concentric-rings` |
| Shapes | `low-poly`, `stained-glass`, `triangles`, `circle-packing`, `hex-mosaic`, `voxel` |
| Craft | `toy-bricks`, `cross-stitch`, `knit`, `fuse-beads`, `mosaic` |
| Drawn | `oil-paint`, `pencil-sketch`, `crosshatch` |

## Looks

Pass an id with `--look`.

`a-classic` (Classic ASCII), `a-phosphor` (Green terminal), `a-colorblocks` (Color block ASCII), `br-cyan` (Braille cyan), `br-ink` (Braille on white), `h-color` (Half block color), `px-pop` (Pixel punctuation), `d-handheld` (Handheld green), `d-atkinson` (1-bit desktop), `d-color` (Dither color), `d-sepia` (Sepia dither), `led-amber` (LED amber), `led-ice` (LED ice), `ht-sun` (Halftone sunshine), `ht-color` (Halftone color), `cmyk` (Navy rosette print), `riso` (Risograph), `riso-sun` (Orange riso), `poster-screen` (Screenprint), `poster-sticker` (Poster sticker), `stipple-gold` (Stipple gold), `wood` (Woodcut), `comic` (Comic ink), `comic-sticker` (Comic sticker), `engraved-note` (Banknote), `scan-navy` (Scanline navy), `spiral-ink` (Spiral), `flow-red` (Flow lines), `contour-topo` (Topographic), `rings-ink` (Record rings), `low-duo` (Low poly duotone), `glass` (Stained glass), `tri-photo` (Triangles), `hex-photo` (Honeycomb), `bricks` (Toy bricks), `beads` (Fuse beads), `beads-ember` (Ember beads), `knit-color` (Knit), `knit-wool` (Wool knit), `stitch` (Cross-stitch), `mosaic-tiles` (Tile mosaic), `voxel-candy` (Candy cubes), `oil-blur` (Painted over blur), `pencil` (Pencil sketch), `block-duo` (Duotone blocks), `thermal` (Thermal camera), `sorted` (Pixel sorted), `mirrors` (Kaleidoscope), `afterimage` (Afterimage), `marbled` (Marbled ink), `ribbed` (Behind fluted glass), `anamorphic` (Light streaks), `projection` (Hologram).

## Colors

Presets: `white-on-purple` (default), `purple-on-white`, `pink-on-white`, `purple-pink-on-white`, `navy`, `soft-blue`, `royal-blue`, `black`.

For your own colors, pass `--background`, `--ink`, and optionally `--accent`, as hex values or names.

```sh
portraitator render headshot.jpg --style voxel --background white --ink "deep purple" --accent "#FF9292"
```
