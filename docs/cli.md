# Command-line renderer

## Install and render

Run these commands from the [bundled skill directory](../plugins/ascii-portraitator/skills/ascii-portraitator/) or the extracted standalone skill. Replace `headshot.jpg` with the path to your photo. On Windows, use `py -3` if that's how you invoke Python.

```sh
python -m pip install -r requirements.txt
python scripts/render.py headshot.jpg --style dither --preset white-on-purple
```

The default output directory is `portraits/`. Use `--out` to choose another folder. When running from another working directory, pass the path to `scripts/render.py`.

## Keep the scene or isolate the subject

Keep the entire photo, preserve its aspect ratio, and render in its original colors.

```sh
python scripts/render.py scene.jpg --style pixel --matte keep --aspect original --color-mode photo
```

Use `--color-mode photo-palette --palette-size 6` to reduce the source colors to a smaller palette. Use `--aspect 4:5` or another supported ratio to crop the frame.

For busy backgrounds, install the optional CPU model backend with Python 3.12 or 3.13. The model downloads on first use and runs locally. [rembg setup and local models](https://github.com/danielgatis/rembg#installation)

```sh
python -m pip install -r requirements-masking.txt
python scripts/render.py headshot.jpg --style pixel --matte person --model isnet-general-use
```

For a solid screen, pass `--matte key --key "deep purple"`. For an aligned grayscale mask, pass `--mask headshot-mask.png`. White preserves the subject and black removes the backdrop.

## Turn the photo

The options in this section and the next belong to the `portraitator` program; `scripts/render.py` does not take them.

`--rotate` turns it clockwise by 90, 180 or 270 degrees, then `--flip-x` mirrors it left to right and `--flip-y` top to bottom, and then `--straighten` turns it by -45 to 45 degrees, clockwise, enlarged so that no corner is empty. The crop is made in the turned picture. A `--mask` stays aligned with the photo as it is in the file.

```sh
portraitator render scene.jpg --rotate 90 --straighten -2.5
```

## Put your own picture behind the subject

`--picture` takes a PNG, JPEG or WebP and puts it behind the cut out subject, whatever background the recipe or look has. The picture is not turned with the photo, and one longer than 4096 pixels is scaled down. A recipe's `backdropPicture` sets how it fits and how soft it is, and `backdropOpacity` how strong it is.

```sh
portraitator render headshot.jpg --style ascii --picture studio-wall.jpg
```

With nothing cut out, as with `--matte keep`, the picture is refused. A look that uses a picture of its own, drawn without `--picture`, has its background color there and says so.

`portraitator grid` takes all of them too. The MCP server of `portraitator mcp` takes the same settings as the options `rotate`, `flip_x`, `flip_y`, `straighten` and `picture`, the last a path within the workspace.

## Compare styles and export text

```sh
python scripts/render.py headshot.jpg --style all --preset purple-on-white --out portraits
python scripts/render.py headshot.jpg --grid --preset white-on-purple
python scripts/render.py headshot.jpg --grid --grid-styles braille halftone crosshatch hex-mosaic poster-ink scanlines
python scripts/render.py headshot.png --style braille --text --size 4096
```

- `--grid` writes one 4096 × 2833 PNG. Supply six distinct styles with `--grid-styles` to set the panel order.
- `--text` adds a text file for ASCII, block, and Braille styles. The PNG retains the tonal colors, including both halves of a half-block cell.
- `--columns` sets cell density, `--padding` controls space around the subject, and `--size` sets the longest edge of a single image. The default is 2000 pixels.
- `--palettes` loads a different registry. For one render, pass `--background`, `--ink`, and optionally `--accent`. [Style names, presets, and custom colors](styles-and-palettes.md)

Run `python scripts/render.py --help` for the full option list.
