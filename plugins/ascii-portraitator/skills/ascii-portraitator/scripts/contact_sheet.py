"""Compose one 4K PNG with six styles rendered from the same frame."""
from PIL import Image, ImageDraw

from styles import STYLES, font_at, render

DEFAULT_GRID_STYLES = ("ascii", "dither", "voxel", "pixel", "half-block", "full-block")
LABELS = {
    "ascii": "ASCII",
    "dense": "Dense ASCII",
    "dither": "Retro dither",
    "voxel": "Voxel cubes",
    "pixel": "Pixel punctuation",
    "half-block": "Half-block glyphs",
    "full-block": "Full-block glyphs",
    "braille": "Braille dots",
    "halftone": "Halftone dots",
    "crosshatch": "Crosshatch",
    "hex-mosaic": "Hex mosaic",
    "poster-ink": "Poster ink",
    "scanlines": "Scanline bands",
}


def render_grid(frame, palette, selected, columns, *, color_mode="palette", palette_size=8):
    grid = Image.new("RGB", (4096, 2833), "#F7F1FB")
    draw = ImageDraw.Draw(grid)
    font = font_at(46)
    for index, style in enumerate(selected):
        row, col = divmod(index, 3)
        x, y = 43 + col * 1365, 38 + row * 1417
        tile, _ = render(frame, style, palette, 1280, columns or STYLES[style],
                         color_mode=color_mode, palette_size=palette_size)
        draw.rectangle((x, y, x + 1279, y + 1279), fill=palette[0])
        grid.paste(tile, (x + (1280 - tile.width) // 2, y + (1280 - tile.height) // 2))
        draw.text((x, y + 1301), LABELS[style], font=font, anchor="lt", fill="#2C0842")
    return grid
