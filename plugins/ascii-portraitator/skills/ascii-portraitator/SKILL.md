---
name: ascii-portraitator
description: Turn a supplied photo into ASCII, pixel, print, line or craft-style art with the portraitator program. Use for team headshots, avatar variations, style comparisons, and website portrait images from real photos.
---

# ASCII Portraitator

Use the supplied photo as the source for the face, hair, and expression. The `portraitator` program draws the portrait from the photo and does not synthesize facial features.

## Check the program

Run `portraitator --help`. If the command is missing, read [setup](references/usage.md#set-up) and ask before you build or install anything. It needs Google Chrome or Chromium on this computer; without one, `render` ends with exit code 3 and says what to install.

## Ask for creative choices

If style or palette is missing, ask for the missing choices together before rendering.

- **Look** — a ready-made combination of style, colors, and effects, such as `a-classic` (Classic ASCII), `riso` (Risograph), or `poster-sticker` (Poster sticker). Pass its id with `--look`; [usage](references/usage.md#looks) lists all of them.
- **Style** — one of 40, listed by group in [usage](references/usage.md#styles). For Dense ASCII, use ASCII at 228 columns.
- **Palette** — one of the [presets](references/usage.md#colors), or a custom one: ask for background and ink, plus an optional accent. Accept hex values or color names. If they only name a background, offer a contrasting ink in the same question.

Follow the photo, style, and palette choices already given. Offer source colors or a detected palette when the user wants the artwork to retain the photo's colors. Use `--matte keep --aspect original --color-mode photo` to keep the whole scene and its proportions. For a limited set of source colors use `--color-mode photo-palette --palette-size 6`. If the user delegates choices, pick `dither` and the default preset. Export at 2000 pixels unless they specify a size.

## Render and check

1. Run `portraitator render <photo>` with the chosen options. Results go to `portraits/`, or the folder given with `--out`.
2. The default matte handles transparent cutouts and simple studio backdrops. For busy scenes or tricky edges use `--matte person`, which runs a model on this computer. For a colored screen, `--matte key --key <screen color>` separates the screen from the output palette. An aligned white-on-black `--mask` takes precedence.
3. Never pass a `fal:` model unless the user asked for it: it sends the photo to fal.ai.
4. Review the portrait for recognizability, subject framing, and stray background fragments. If the cutout is wrong, ask for a transparent cutout or an aligned mask, or suggest correcting it with the brush in the editor.
5. Return the selected files and identify the style, palette, and dimensions. Use `--text` for editable characters beside the PNG and `--format svg` for vector output of the character styles. Use `portraitator grid <photo>` for six styles in one 4096 × 2833 PNG; pass `--styles` with six styles if the user chooses the tiles or their order.

Running `portraitator` alone opens the editor in the browser, with live preview, cutout brushes, crop, layers, text, and export.
