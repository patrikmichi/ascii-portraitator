# Command line

## Install and render

[Build the program](development.md#build) and put it on your `PATH`. It draws with Google Chrome or Chromium, which has to be installed. Without one, `render` ends with exit code 3 and says what to install.

```sh
portraitator render headshot.jpg --style dither --preset white-on-purple
```

Photos can be PNG, JPEG, WebP, or another format that Chrome opens. Results go to `portraits/`. Use `--out` to choose another folder.

## Keep the scene or isolate the subject

Keep the entire photo, preserve its aspect ratio, and render in its original colors.

```sh
portraitator render scene.jpg --style pixel --matte keep --aspect original --color-mode photo
```

Use `--color-mode photo-palette --palette-size 6` to reduce the source colors to a smaller palette. Use `--aspect 4:5` or another supported ratio to crop the frame.

For busy backgrounds, cut out the person with the built-in model. It runs on this computer and needs no download. `--model u2netp` and `--model isnet-general-use` from version 0.4.0 are still accepted, but use this model, so a cutout can differ from the earlier one.

```sh
portraitator render headshot.jpg --style pixel --matte person
```

For a solid screen, pass `--matte key --key "deep purple"`. For an aligned grayscale mask, pass `--mask headshot-mask.png`. White preserves the subject and black removes the backdrop.

## Turn the photo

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

## Use another cutout model

`portraitator models add` copies your own ONNX model into the model folder, where the editor, `render`, and the MCP server find it by its id. `models list` and `models remove` manage the folder. Check the license of a model before you use its results.

```sh
portraitator models add my-model.onnx --input-size 1024 --id my-model
portraitator render headshot.jpg --matte person --model my-model
```

A model named `fal:<endpoint>` runs at [fal.ai](https://fal.ai) with your own key and **sends the photo there**. Nothing is sent unless you name such a model. `portraitator fal login` reads the key from standard input and keeps it in the system keychain; the `FAL_KEY` environment variable takes precedence over it.

```sh
portraitator render headshot.jpg --matte person --model fal:fal-ai/birefnet/v2
```

## Start from a look or a recipe

`--look` starts from a [curated look](styles-and-palettes.md#looks), and `--recipe` from a recipe file. What the other options say goes on top. `--set` changes one setting of a style or effect and can be repeated.

```sh
portraitator render headshot.jpg --look riso --set risograph.columns=100
```

## Compare styles and export text

```sh
portraitator render headshot.jpg --style all --preset purple-on-white --out portraits
portraitator grid headshot.jpg --preset white-on-purple
portraitator grid headshot.jpg --styles braille,halftone,crosshatch,hex-mosaic,poster-ink,scanlines
portraitator render headshot.png --style braille --text --size 4096
portraitator render headshot.jpg --style ascii --format svg
```

- `grid` writes one 4096 × 2833 PNG. Name six distinct styles with `--styles` to set the panel order.
- `--text` adds a text file for the styles made of characters. `--format` writes SVG or text in place of the PNG.
- `--columns` sets cell density, `--padding` controls space around the subject, and `--size` sets the longest edge of a single image, up to 8192 pixels. The default is 2000.
- `--palettes` loads a different palette file. For one render, pass `--background`, `--ink`, and optionally `--accent`. [Styles, looks, and colors](styles-and-palettes.md)

Run `portraitator render --help` for the full option list.
