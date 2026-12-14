"""Read and resolve the shared palette registry and interpolate its colors."""
import json
import re
from pathlib import Path

from PIL import Image, ImageColor

PALETTE_PATH = Path(__file__).resolve().parents[1] / "palettes.yaml"
COLOR_MODES = ("palette", "photo", "photo-palette")


def clamp(value, lower=0., upper=1.):
    return min(upper, max(lower, value))


def read_palettes(path):
    try:
        config = json.loads(path.read_text(encoding="utf-8"))
        presets = config["presets"]
        default = config["default"]
        aliases = config.get("aliases", {})
        if not isinstance(presets, dict) or default not in presets or not isinstance(aliases, dict):
            raise ValueError("the default must refer to a preset and aliases must be a mapping")
        if any(not isinstance(p, dict) or not all(isinstance(p.get(k), str) for k in ("background", "ink"))
               for p in presets.values()):
            raise ValueError("each preset needs background and ink color strings")
        return config
    except (OSError, KeyError, TypeError, ValueError) as error:
        raise ValueError(f"could not read palette file {path}: {error}") from error


def color(value, aliases):
    value = value.strip()
    resolved = aliases.get(value.lower(), value)
    if re.fullmatch(r"(?:[\da-f]{3}|[\da-f]{6})", resolved, re.IGNORECASE | re.ASCII):
        resolved = "#" + resolved
    rgb = ImageColor.getrgb(resolved)
    if len(rgb) != 3:
        raise ValueError(f"{value!r} must be an opaque hex color or color name")
    return rgb


def luminance(rgb):
    return sum(channel * weight for channel, weight in zip(rgb, (.2126, .7152, .0722))) / 255


def blend(a, b, amount):
    amount = clamp(amount)
    return tuple(round(x + (y - x) * amount) for x, y in zip(a, b))


def palette_at(palette, amount):
    bg, ink, accent = palette
    if accent is None:
        return blend(bg, ink, amount)
    midpoint = .63
    if amount <= midpoint:
        return blend(bg, accent, amount / midpoint)
    return blend(accent, ink, (amount - midpoint) / (1 - midpoint))


def detect_swatches(frame, count):
    """Reduce opaque subject colors into a deterministic set of representative swatches."""
    sampled = frame.resize((64, 64), Image.Resampling.BOX)
    pixels = sampled.get_flattened_data() if hasattr(sampled, "get_flattened_data") else sampled.getdata()
    colors = [pixel[:3] for pixel in pixels if pixel[3] >= 180]
    if not colors:
        raise ValueError("No visible subject colors to sample.")
    boxes = [colors]
    while len(boxes) < count:
        def candidate(box):
            ranges = [max(p[c] for p in box) - min(p[c] for p in box) for c in range(3)]
            channel = max(range(3), key=ranges.__getitem__)
            return (ranges[channel] ** 2 * len(box), channel)

        scores = [candidate(box) for box in boxes]
        index = max(range(len(boxes)), key=lambda i: scores[i][0])
        score, channel = scores[index]
        if not score:
            break
        ordered = sorted(boxes.pop(index), key=lambda pixel: pixel[channel])
        middle = len(ordered) // 2
        boxes.extend((ordered[:middle], ordered[middle:]))
    return tuple(tuple(round(sum(p[c] for p in box) / len(box)) for c in range(3)) for box in boxes)


def closest_swatch(rgb, swatches):
    return min(swatches, key=lambda swatch: sum(
        weight * (channel - target) ** 2
        for channel, target, weight in zip(rgb, swatch, (2, 4, 3))
    ))


def cell_ink(palette, rgb, coverage, amount, tint=0):
    if rgb is None:
        return palette_at(palette, amount)
    if tint:
        rgb = blend(rgb, (255, 255, 255) if tint > 0 else (0, 0, 0), abs(tint))
    return blend(palette[0], rgb, coverage)


def resolve_palette(registry, preset=None, background=None, ink=None, accent=None):
    presets = registry["presets"]
    name = preset or registry["default"]
    if name not in presets:
        raise ValueError(f"unknown preset {name!r}; choose from {', '.join(presets)}")
    selected = presets[name]
    aliases = registry.get("aliases", {})
    accent = accent or (selected.get("accent") if not background and not ink else None)
    return (
        color(background or selected["background"], aliases),
        color(ink or selected["ink"], aliases),
        color(accent, aliases) if accent else None,
    )
