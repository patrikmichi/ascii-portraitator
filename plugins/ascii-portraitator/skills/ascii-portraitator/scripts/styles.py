"""Sample the framed portrait and draw each visual style."""
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from palette import clamp, luminance, palette_at

STYLES = {"ascii": 168, "dense": 228, "dither": 160, "voxel": 78, "pixel": 70, "half-block": 112, "full-block": 92}
BAYER = ((0, 8, 2, 10), (12, 4, 14, 6), (3, 11, 1, 9), (15, 7, 13, 5))
RAMP = " .,:;-+=*%#@"
PIXEL_STAMPS = [(0, 0, 0, 0, 0, 0, 0, 0), (0, 0, 0, 0, 8, 12, 0, 0), (0, 0, 0, 0, 8, 12, 12, 0), (0, 0, 12, 0, 8, 12, 0, 0), (0, 0, 12, 0, 0, 28, 12, 0), (0, 0, 0, 127, 0, 0, 0, 0), (0, 8, 8, 126, 8, 0, 0, 0), (0, 0, 62, 0, 62, 0, 0, 0), (0, 8, 42, 28, 42, 8, 0, 0), (6, 9, 14, 54, 72, 48, 0, 0), (40, 126, 52, 20, 63, 10, 0, 0), (24, 102, 123, 69, 121, 3, 14, 0)]
FONT_PATHS = ("/System/Library/Fonts/Menlo.ttc", "C:/Windows/Fonts/consolab.ttf",
              "DejaVuSansMono-Bold.ttf", "Courier New.ttf")


def font_at(size):
    for path in FONT_PATHS:
        try:
            return ImageFont.truetype(path, size, index=1 if path.endswith("Menlo.ttc") else 0)
        except OSError:
            continue
    return ImageFont.load_default(size=round(size))


def sample_grid(frame, columns, rows, light_ink, *, antialias=False):
    sampled = frame.resize((columns, rows), Image.Resampling.BOX)
    if antialias:
        # Smooth fine textures at the cell scale, including when a project changes density.
        radius = (.46 * max(0, frame.width / columns - 1), .46 * max(0, frame.height / rows - 1))
        if any(radius):
            filtered = frame.convert("RGBa").filter(ImageFilter.GaussianBlur(radius))
            filtered = filtered.resize((columns, rows), Image.Resampling.BOX).convert("RGBA")
            # Keep the original coverage so blending tones can't widen the silhouette.
            filtered.putalpha(sampled.getchannel("A"))
            sampled = filtered
    pixels = list(sampled.getdata() if not hasattr(sampled, "get_flattened_data") else sampled.get_flattened_data())
    levels = sorted(luminance(pixel[:3]) for pixel in pixels if pixel[3] >= 180)
    if not levels:
        raise ValueError("the rendered grid has no visible subject")
    lo = min(.30, levels[int((len(levels) - 1) * .028)])
    hi = max(lo + .23, .50, levels[int((len(levels) - 1) * .965)])
    for index, (r, g, b, alpha) in enumerate(pixels):
        if alpha < 16:
            yield None
            continue
        level = clamp((luminance((r, g, b)) - lo) / (hi - lo))
        if not light_ink:
            level = 1 - level
        y, x = divmod(index, columns)
        noise = (BAYER[y % 4][x % 4] - 7.5) / 16
        coverage = (alpha / 255) ** .75
        yield clamp((.155 + .845 * level ** .88 + .025 * noise) * coverage), coverage


def render_pixels(frame, palette, size, columns):
    background, ink, _ = palette
    image = Image.new("RGB", (columns * 9, columns * 9), background)
    draw = ImageDraw.Draw(image)
    levels = sample_grid(frame, columns, columns, luminance(ink) > luminance(background))
    for index, sample in enumerate(levels):
        if sample is None:
            continue
        strength, coverage = sample
        row, col = divmod(index, columns)
        x, y = col * 9, row * 9
        level = round(strength * 5) / 5
        draw.rectangle((x, y, x + 8, y + 8), fill=palette_at(palette, .09 * coverage + .65 * level))
        density = min(11, 1 + int(strength * 9) + (BAYER[row % 4][col % 4] > 12))
        stamp_ink = palette_at(palette, .47 * coverage + .53 * strength)
        for dy, bits in enumerate(PIXEL_STAMPS[density]):
            for dx in range(7):
                if bits & (1 << dx):
                    image.putpixel((x + 1 + dx, y + dy), stamp_ink)
    return image.resize((size, size), Image.Resampling.NEAREST), ""


def render_blocks(frame, style, palette, size, columns):
    half = style == "half-block"
    rows = 2 * round(columns / 2) if half else columns
    background, ink, _ = palette
    levels = list(sample_grid(frame, columns, rows, luminance(ink) > luminance(background), antialias=True))
    colors = [background if sample is None else palette_at(palette, sample[0]) for sample in levels]
    visible = [sample is not None and sample[1] >= .495 for sample in levels]
    tiles = Image.new("RGB", (columns, rows), background)
    tiles.putdata(colors)
    lines = []
    step = 2 if half else 1
    for row in range(0, rows, step):
        line = []
        for col in range(columns):
            top = visible[row * columns + col]
            if not half:
                line.append("█" if top else " ")
                continue
            bottom = visible[(row + 1) * columns + col]
            if not top:
                line.append("▄" if bottom else " ")
            elif bottom and colors[row * columns + col] == colors[(row + 1) * columns + col]:
                line.append("█")
            else:
                line.append("▀")
        lines.append("".join(line))
    return tiles.resize((size, size), Image.Resampling.NEAREST), "\n".join(lines)


def render(frame, style, palette, size, columns):
    if style == "pixel":
        return render_pixels(frame, palette, size, columns)
    if style in ("half-block", "full-block"):
        return render_blocks(frame, style, palette, size, columns)
    is_text = style in ("ascii", "dense")
    rows = round(columns * 2 / 3) if is_text else columns
    background, ink, _ = palette
    image = Image.new("RGB", (size, size), background)
    draw = ImageDraw.Draw(image)
    cell_w, cell_h = size / columns, size / rows
    font = font_at(cell_w / .602) if is_text else None
    baseline = (cell_h + font.getmetrics()[0] - font.getmetrics()[1]) / 2 if is_text else 0
    levels = sample_grid(frame, columns, rows, luminance(ink) > luminance(background))
    text = []
    for index, sample in enumerate(levels):
        row, col = divmod(index, columns)
        x, y = col * cell_w, row * cell_h
        if sample is None:
            if is_text:
                text.append(" ")
            continue
        strength, coverage = sample
        noise = (BAYER[row % 4][col % 4] + .5) / 16
        if is_text:
            mark = RAMP[min(len(RAMP) - 1, int(strength * (len(RAMP) - 1) + noise))]
            text.append(mark)
            if mark != " ":
                draw.text((x + cell_w / 2, y + baseline), mark, font=font, anchor="ms",
                          fill=palette_at(palette, (.66 + .34 * strength) * coverage))
        elif style == "dither":
            level = min(3, int(strength * 3 + noise))
            draw.rectangle((round(x), round(y), round(x + cell_w) - 1, round(y + cell_h) - 1),
                           fill=palette_at(palette, level / 3))
        elif style == "voxel":
            w = cell_w
            draw.polygon(((x + w*.69, y + w*.26), (x + w*.92, y + w*.055),
                          (x + w*.92, y + w*.74), (x + w*.69, y + w*.945)),
                         fill=palette_at(palette, strength - .15 * coverage))
            draw.polygon(((x, y + w*.26), (x + w*.23, y + w*.055),
                          (x + w*.92, y + w*.055), (x + w*.69, y + w*.26)),
                         fill=palette_at(palette, strength + .18 * coverage))
            draw.rectangle((round(x), round(y + w*.26), round(x + w*.69), round(y + w*.945)),
                           fill=palette_at(palette, strength))
    output_text = "\n".join("".join(text[i:i + columns]) for i in range(0, len(text), columns))
    return image, output_text
