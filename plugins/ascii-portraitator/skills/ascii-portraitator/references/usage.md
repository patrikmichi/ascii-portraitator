# Usage

Attach a headshot in a code-enabled chat, then ask:

> Use the ascii-portraitator skill on my attached photo. Ask me which style and palette to use if I haven't supplied them.

The commands below run from the directory containing this skill's `SKILL.md` and `palettes.yaml`. When running the CLI from another working directory, use the full script path and pass `--out` for a writable output directory.

## Python CLI

Install the lightweight base requirements on Windows, macOS, or Linux.

```sh
python -m pip install -r requirements.txt
```

For photos with busy backgrounds, use Python 3.12 or 3.13 and install the optional CPU model backend. The first call downloads the selected model. Mask inference runs locally. [rembg setup and local models](https://github.com/danielgatis/rembg#installation)

```sh
python -m pip install -r requirements-masking.txt
```

Use `py -3` if that is how Python is launched on your Windows system.

```sh
python scripts/render.py headshot.jpg --style dither --preset white-on-purple
python scripts/render.py headshot.jpg --style all --preset purple-on-white --out portraits
python scripts/render.py headshot.jpg --grid --preset white-on-purple --matte person --model isnet-general-use
python scripts/render.py headshot.jpg --grid --grid-styles braille halftone crosshatch hex-mosaic poster-ink scanlines
python scripts/render.py headshot.png --style braille --text
python scripts/render.py headshot.jpg --style voxel --background white --ink "deep purple" --accent "#FF9292"
python scripts/render.py headshot.jpg --style pixel --matte person --model isnet-general-use
python scripts/render.py headshot.png --style half-block --matte key --key "deep purple" --text
```

For an aligned grayscale mask, white preserves the subject and black removes the backdrop.

```sh
python scripts/render.py headshot.jpg --mask headshot-mask.png --style all --size 4096
```

Use `--columns` for custom density, `--padding` for space around the subject, and `--size` to choose output resolution independently. The `--text` option adds ASCII or UTF-8 block text alongside the PNG. The PNG preserves all tonal colors, including both halves of each half-block cell.

The `--grid` option produces one 4096 × 2833 PNG with the default six styles. To set the panel order, pass six different styles with `--grid-styles`, for example `--grid-styles ascii dense dither voxel pixel full-block`.

## Palette registry

Edit `palettes.yaml` to change the default or add a named preset. The file uses JSON-compatible YAML, so Python and JavaScript read it without additional parsers. Each preset has a `label`, `background`, and `ink`, plus an optional `accent`. An `aliases` mapping can give brand colors human-readable names. Use `--palettes` to point the CLI to a different registry, or use one-off `--background`, `--ink`, and `--accent` flags.

## Browser

Start the local server from the skill directory. Open `assets/renderer.html` directly or open `http://127.0.0.1:8765`. With the optional masking requirements, both use the same local person model as the CLI's high-quality mode.

```sh
python scripts/serve.py
```

The browser reads `palettes.yaml` at startup. When opening the HTML directly, enter your own background and ink colors or load the registry from the picker. Hex values may include or omit the leading `#`. Photos are processed locally. Use an existing transparent cutout or aligned mask for busy backgrounds, edit the cutout with the browser brushes, or use the Python CLI for automatic person masking. **Frame crop** shows head and chin guides. Adjusting it locks the crop across styles and exports. **Fit to cutout** restores automatic framing.

For website integration, load `scripts/renderer.js`, call `PortraitRenderer.configure(registry)` with the parsed palette registry, then call `PortraitRenderer.render(imageData, canvas, options)`. Pass an `ImageData` sampled at up to about 640 pixels on the longest edge. Options include `style`, `preset`, `size`, `background`, `ink`, `accent`, `matte`, `key`, `tolerance`, `padding`, and `columns`.
