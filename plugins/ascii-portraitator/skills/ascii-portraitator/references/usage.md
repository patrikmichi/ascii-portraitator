# Usage

## Set up

The program is one file with the editor inside. It draws with Google Chrome or Chromium, which has to be installed; nothing is downloaded for it.

Build it from a checkout of [the repository](https://github.com/patrikmichi/ascii-portraitator) with Go 1.27 or later, Node.js 24 or later, and pnpm. The web build comes first, because the program contains it.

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

## Colors

Presets: `white-on-purple` (default), `purple-on-white`, `pink-on-white`, `purple-pink-on-white`, `navy`, `soft-blue`, `royal-blue`, `black`.

For your own colors, pass `--background`, `--ink`, and optionally `--accent`, as hex values or names.

```sh
portraitator render headshot.jpg --style voxel --background white --ink "deep purple" --accent "#FF9292"
```
