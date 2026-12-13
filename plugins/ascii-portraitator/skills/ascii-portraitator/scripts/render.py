#!/usr/bin/env python3
"""Render stylized portraits or a six-style PNG grid using Pillow."""
import argparse
from pathlib import Path

from contact_sheet import DEFAULT_GRID_STYLES, render_grid
from matte import prepare
from palette import PALETTE_PATH, color, read_palettes, resolve_palette
from styles import STYLES, render


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("photo", type=Path)
    output = parser.add_mutually_exclusive_group()
    output.add_argument("--style", choices=(*STYLES, "all"), default="dither")
    output.add_argument("--grid", action="store_true", help="export one 4096 × 2833 PNG with six styles")
    parser.add_argument("--grid-styles", nargs=6, choices=STYLES, metavar="STYLE",
                        help="six distinct styles in panel order, used with --grid")
    parser.add_argument("--preset", help="preset name from the selected palette file")
    parser.add_argument("--palettes", type=Path, default=PALETTE_PATH, help="custom palette registry")
    parser.add_argument("--background")
    parser.add_argument("--ink")
    parser.add_argument("--accent")
    parser.add_argument("--size", type=int, help="square PNG size, default 2000")
    parser.add_argument("--columns", type=int)
    parser.add_argument("--matte", choices=("auto", "alpha", "key", "person", "keep"), default="auto")
    parser.add_argument("--mask", type=Path, help="white foreground, black background")
    parser.add_argument("--key", help="source background color. Independent of output --background")
    parser.add_argument("--tolerance", type=float, default=55)
    parser.add_argument("--padding", type=float, default=.045)
    parser.add_argument("--model", choices=("u2netp", "isnet-general-use"), default="u2netp")
    parser.add_argument("--out", type=Path, default=Path("portraits"))
    parser.add_argument("--text", action="store_true", help="also export text for ASCII, block, and Braille styles")
    args = parser.parse_args()
    size = 2000 if args.size is None else args.size
    if not 200 <= size <= 5000 or (args.columns is not None and not 24 <= args.columns <= 320):
        parser.error("--size must be 200–5000 and --columns 24–320")
    if args.columns is not None and args.columns > size:
        parser.error("--columns cannot exceed the output --size")
    if not 0 <= args.padding <= .30 or not 1 <= args.tolerance <= 150:
        parser.error("--padding must be 0–0.30 and --tolerance 1–150")
    if args.grid and (args.size is not None or args.text):
        parser.error("--grid exports a fixed-size PNG and cannot be combined with --size or --text")
    if args.grid_styles and (not args.grid or len(set(args.grid_styles)) != 6):
        parser.error("--grid-styles requires --grid and six distinct styles")
    try:
        registry = read_palettes(args.palettes)
        colors = resolve_palette(registry, args.preset, args.background, args.ink, args.accent)
        aliases = registry.get("aliases", {})
        frame = prepare(args.photo, args.matte, args.mask, color(args.key, aliases) if args.key else None,
                        args.tolerance, args.model, args.padding)
        args.out.mkdir(parents=True, exist_ok=True)
        if args.grid:
            png = args.out / f"{args.photo.stem}-3x2-4k.png"
            render_grid(frame, colors, args.grid_styles or DEFAULT_GRID_STYLES, args.columns).save(png, optimize=True)
            print(png)
            return
        for style in STYLES if args.style == "all" else (args.style,):
            filename = args.out / f"{args.photo.stem}-{style}"
            image, text = render(frame, style, colors, size, args.columns or min(STYLES[style], size))
            png = filename.with_name(filename.name + ".png")
            image.save(png, optimize=True)
            print(png)
            if args.text and text:
                filename.with_name(filename.name + ".txt").write_text(text + "\n", encoding="utf-8")
    except (OSError, ValueError, RuntimeError) as error:
        parser.exit(1, f"Render failed: {error}\n")


if __name__ == "__main__":
    main()
