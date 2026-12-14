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
