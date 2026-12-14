"""Sample the framed portrait and draw each visual style."""
from math import sqrt

from PIL import Image, ImageDraw, ImageFilter, ImageFont

from palette import cell_ink, clamp, closest_swatch, detect_swatches, luminance

STYLES = {
    "ascii": 168, "dense": 228, "dither": 160, "voxel": 78, "pixel": 70,
    "half-block": 112, "full-block": 92, "braille": 78, "halftone": 100,
    "crosshatch": 68, "hex-mosaic": 76, "poster-ink": 188, "scanlines": 98,
}
STYLE_NAMES = tuple(name for name in STYLES if name != "dense")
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


def sample_grid(frame, columns, rows, light_ink, *, antialias=False, swatches=None):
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
        rgb = (r, g, b)
        if swatches:
            rgb = closest_swatch(rgb, swatches)
        yield clamp((.155 + .845 * level ** .88 + .025 * noise) * coverage), coverage, rgb if swatches is not None else None


def marks_are_light(palette, swatches):
    return luminance(palette[1]) > luminance(palette[0]) if swatches is None else luminance(palette[0]) < .5


def output_dimensions(frame, size):
    scale = size / max(frame.size)
    return tuple(max(1, round(value * scale)) for value in frame.size)


def render_pixels(frame, palette, size, columns, swatches):
    background = palette[0]
    rows = max(1, round(columns * frame.height / frame.width))
    image = Image.new("RGB", (columns * 9, rows * 9), background)
    draw = ImageDraw.Draw(image)
    levels = sample_grid(frame, columns, rows, marks_are_light(palette, swatches), swatches=swatches)
    for index, sample in enumerate(levels):
        if sample is None:
            continue
        strength, coverage, rgb = sample
        row, col = divmod(index, columns)
        x, y = col * 9, row * 9
        level = round(strength * 5) / 5
        draw.rectangle((x, y, x + 8, y + 8), fill=cell_ink(palette, rgb, coverage, .09 * coverage + .65 * level, -.26))
        density = min(11, 1 + int(strength * 9) + (BAYER[row % 4][col % 4] > 12))
        stamp_ink = cell_ink(palette, rgb, coverage, .47 * coverage + .53 * strength, .22)
        for dy, bits in enumerate(PIXEL_STAMPS[density]):
            for dx in range(7):
                if bits & (1 << dx):
                    image.putpixel((x + 1 + dx, y + dy), stamp_ink)
    return image.resize(output_dimensions(frame, size), Image.Resampling.NEAREST), ""


def render_blocks(frame, style, palette, size, columns, swatches):
    half = style == "half-block"
    target_rows = columns * frame.height / frame.width
    rows = max(2, 2 * round(target_rows / 2)) if half else max(1, round(target_rows))
    background = palette[0]
    levels = list(sample_grid(frame, columns, rows, marks_are_light(palette, swatches), antialias=True, swatches=swatches))
    colors = [background if sample is None else cell_ink(palette, sample[2], sample[1], sample[0])
              for sample in levels]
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
    return tiles.resize(output_dimensions(frame, size), Image.Resampling.NEAREST), "\n".join(lines)


def render_braille(frame, palette, size, columns, swatches):
    rows = max(1, round(columns * frame.height / frame.width / 2))
    dot_columns, dot_rows = columns * 2, rows * 4
    width, height = output_dimensions(frame, size)
    image = Image.new("RGB", (width, height), palette[0])
    draw = ImageDraw.Draw(image)
    dots = list(sample_grid(frame, dot_columns, dot_rows, marks_are_light(palette, swatches), swatches=swatches))
    dot_width, dot_height = width / dot_columns, height / dot_rows
    radius = min(dot_width, dot_height) * .32
    dot_bits = ((1, 8), (2, 16), (4, 32), (64, 128))
    lines = []
    for row in range(rows):
        line = []
        for col in range(columns):
            bits = 0
            for dy, pair in enumerate(dot_bits):
                for dx, bit in enumerate(pair):
                    x, y = col * 2 + dx, row * 4 + dy
                    sample = dots[y * dot_columns + x]
                    if sample is None or sample[0] <= (BAYER[y % 4][x % 4] + .5) / 16:
                        continue
                    bits |= bit
                    cx, cy = (x + .5) * dot_width, (y + .5) * dot_height
                    draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius),
                                 fill=cell_ink(palette, sample[2], sample[1], .65 + .35 * sample[0], .12))
            line.append(chr(0x2800 + bits) if bits else " ")
        lines.append("".join(line))
    return image, "\n".join(lines)


def render_pattern(frame, style, palette, size, columns, swatches):
    hexagonal = style == "hex-mosaic"
    sample_columns = columns * 2 if hexagonal else columns
    row_scale = 2 / sqrt(3) if hexagonal else .86 if style == "scanlines" else 1
    rows = max(1, round(columns * frame.height / frame.width * row_scale))
    width, height = output_dimensions(frame, size)
    image = Image.new("RGB", (width, height), palette[0])
    draw = ImageDraw.Draw(image)
    levels = sample_grid(frame, sample_columns, rows, marks_are_light(palette, swatches),
                         antialias=True, swatches=swatches)
    w, h = width / sample_columns, height / rows
    for index, sample in enumerate(levels):
        row, col = divmod(index, sample_columns)
        if sample is None or (hexagonal and col % 2 != row % 2):
            continue
        strength, coverage, rgb = sample
        x, y = col * w, row * h
        cx, cy = x + w / 2, y + h / 2
        if style == "halftone":
            radius = .48 * w * sqrt(strength)
            fill = cell_ink(palette, rgb, coverage, (.68 + .32 * strength) * coverage, .12)
            draw.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=fill)
        elif style == "crosshatch":
            draw.rectangle((round(x), round(y), round(x + w) - 1, round(y + h) - 1),
                           fill=cell_ink(palette, rgb, coverage, .37 * strength, -.35))
            fill = cell_ink(palette, rgb, coverage, (.40 + .60 * strength) * coverage, .14)
            line_width = max(1, round(w * (.055 + .11 * strength)))
            draw.line((x + w*.09, y + h*.91, x + w*.91, y + h*.09), fill=fill, width=line_width)
            if strength > .36:
                draw.line((x + w*.10, y + h*.50, x + w*.50, y + h*.10), fill=fill, width=line_width)
                draw.line((x + w*.50, y + h*.90, x + w*.90, y + h*.50), fill=fill, width=line_width)
            if strength > .65:
                draw.line((x + w*.12, y + h*.12, x + w*.88, y + h*.88), fill=fill, width=line_width)
        elif hexagonal:
            dx, dy = .95 * w, .63 * h
            points = ((cx, cy - dy), (cx + dx, cy - dy / 2), (cx + dx, cy + dy / 2),
                      (cx, cy + dy), (cx - dx, cy + dy / 2), (cx - dx, cy - dy / 2))
            draw.polygon(points, fill=cell_ink(palette, rgb, coverage, strength))
        elif style == "poster-ink":
            level = round(strength * 5) / 5
            draw.rectangle((round(x), round(y), round(x + w) - 1, round(y + h) - 1),
                           fill=cell_ink(palette, rgb, coverage, level))
        else:
            thickness = h * (.10 + .70 * strength)
            draw.rectangle((round(x), round(cy - thickness / 2), round(x + w) - 1, round(cy + thickness / 2)),
                           fill=cell_ink(palette, rgb, coverage, (.52 + .48 * strength) * coverage, .10))
    return image, ""


def render(frame, style, palette, size, columns, *, color_mode="palette", palette_size=8):
    swatches = None
    if color_mode == "photo-palette":
        swatches = detect_swatches(frame, palette_size)
    elif color_mode == "photo":
        swatches = detect_swatches(frame, 5) if style == "poster-ink" else ()
    if style == "pixel":
        return render_pixels(frame, palette, size, columns, swatches)
    if style in ("half-block", "full-block"):
        return render_blocks(frame, style, palette, size, columns, swatches)
    if style == "braille":
        return render_braille(frame, palette, size, columns, swatches)
    if style in ("halftone", "crosshatch", "hex-mosaic", "poster-ink", "scanlines"):
        return render_pattern(frame, style, palette, size, columns, swatches)
    is_text = style in ("ascii", "dense")
    target_rows = columns * frame.height / frame.width
    rows = max(1, round(target_rows * 2 / 3 if is_text else target_rows))
    width, height = output_dimensions(frame, size)
    image = Image.new("RGB", (width, height), palette[0])
    draw = ImageDraw.Draw(image)
    cell_w, cell_h = width / columns, height / rows
    font = font_at(cell_w / .602) if is_text else None
    baseline = (cell_h + font.getmetrics()[0] - font.getmetrics()[1]) / 2 if is_text else 0
    levels = sample_grid(frame, columns, rows, marks_are_light(palette, swatches), swatches=swatches)
    text = []
    for index, sample in enumerate(levels):
        row, col = divmod(index, columns)
        x, y = col * cell_w, row * cell_h
        if sample is None:
            if is_text:
                text.append(" ")
            continue
        strength, coverage, rgb = sample
        noise = (BAYER[row % 4][col % 4] + .5) / 16
        if is_text:
            mark = RAMP[min(len(RAMP) - 1, int(strength * (len(RAMP) - 1) + noise))]
            text.append(mark)
            if mark != " ":
                draw.text((x + cell_w / 2, y + baseline), mark, font=font, anchor="ms",
                          fill=cell_ink(palette, rgb, coverage, (.66 + .34 * strength) * coverage, .14))
        elif style == "dither":
            level = min(3, int(strength * 3 + noise))
            draw.rectangle((round(x), round(y), round(x + cell_w) - 1, round(y + cell_h) - 1),
                           fill=cell_ink(palette, rgb, coverage, level / 3, .65 * (level / 3 - strength)))
        elif style == "voxel":
            w = cell_w
            draw.polygon(((x + w*.69, y + w*.26), (x + w*.92, y + w*.055),
                          (x + w*.92, y + w*.74), (x + w*.69, y + w*.945)),
                         fill=cell_ink(palette, rgb, coverage, strength - .15 * coverage, -.24))
            draw.polygon(((x, y + w*.26), (x + w*.23, y + w*.055),
                          (x + w*.92, y + w*.055), (x + w*.69, y + w*.26)),
                         fill=cell_ink(palette, rgb, coverage, strength + .18 * coverage, .22))
            draw.rectangle((round(x), round(y + w*.26), round(x + w*.69), round(y + w*.945)),
                           fill=cell_ink(palette, rgb, coverage, strength))
    output_text = "\n".join("".join(text[i:i + columns]) for i in range(0, len(text), columns))
    return image, output_text
