---
name: ascii-portraitator
description: Render a supplied headshot as ASCII, block glyphs, Braille, or geometric and print styles. Use for team headshots, avatar variations, comparisons, and website portrait PNGs from real photos.
---

# ASCII Portraitator

Use the supplied photo as the source for the face, hair, and expression. Run [the Python CLI](scripts/render.py). It samples the photo directly and draws the portrait without synthesizing facial features.

## Ask for creative choices

If style or palette is missing, ask for the missing choices together before rendering.

- **Style** — ASCII, retro dither, voxel cubes, pixel punctuation, half-block glyphs, full-block glyphs, Braille dots, halftone dots, crosshatch, hex mosaic, poster ink, scanline bands, or all styles. For Dense ASCII, use ASCII at 228 columns.
- **Palette** — read [the palette registry](palettes.yaml) and offer its preset labels. For a custom palette, ask for background and ink, plus an optional accent. Accept hex values or color names. If they only name a background, offer a contrasting ink in the same question.

Follow the photo, style, and palette choices already given. Offer source colors or a detected palette when the user wants the artwork to retain the photo’s colors. Use `--matte keep --aspect original --color-mode photo` to keep the whole scene and its proportions. For a limited set of source colors use `--color-mode photo-palette --palette-size 6`. If the user delegates choices, pick retro dither and the registry’s default preset. Export 2000 × 2000 PNGs unless they specify a size.

## Render and check

1. Read [usage](references/usage.md) for setup and commands.
2. Run `scripts/render.py`. Use the default matte for transparent cutouts and simple studio backdrops. For busy scenes or tricky edges, use `--matte person --model isnet-general-use` with local rembg. For a colored screen, an explicit `--matte key --key <source-background>` separates the input key from the output palette. A supplied white-on-black `--mask` takes precedence.
3. Review the portrait for recognizability, subject framing, and stray background fragments. Try the higher-quality model if the quick model was used, or use a corrected mask. If model setup is unavailable, ask for a transparent cutout or aligned mask.
4. Return the selected PNGs and identify the palette and dimensions. Use `--text` for editable ASCII, block characters, or Unicode Braille. Use `--grid` for a single 4096 × 2833 PNG. Supply `--grid-styles` followed by six styles if the user chooses the tiles or their order.

The [browser renderer](assets/renderer.html) reads the same palette registry and processes transparent, flat-background, or masked inputs on the device. It includes opt-in background removal, soft correction brushes, undo, a lockable crop, single and grid previews, and export size controls.
