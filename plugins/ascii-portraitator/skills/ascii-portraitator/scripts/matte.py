"""Remove the source background and frame the subject for rendering."""
from collections import deque
from functools import lru_cache
from statistics import median

from PIL import Image, ImageChops, ImageFilter, ImageOps

from palette import clamp


def edge_matte(image, target, tolerance):
    width, height = image.size
    pixels = list(image.getdata() if not hasattr(image, "get_flattened_data") else image.get_flattened_data())
    edges = list(range(width)) + list(range((height - 1) * width, height * width))
    for row in range(1, height - 1):
        edges.extend((row * width, (row + 1) * width - 1))
    stride = max(1, len(edges) // 420)
    if target is None:
        samples = [pixels[index] for index in edges[::stride]]
        target = tuple(round(median(sample[c] for sample in samples)) for c in range(3))
    distances = [sum((p[c] - target[c]) ** 2 for c in range(3)) for p in pixels]
    if sum(distances[i] <= (.62 * tolerance) ** 2 for i in edges[::stride]) / len(edges[::stride]) < .55:
        return None
    alpha = bytearray([255]) * len(pixels)
    visited = bytearray(len(pixels))
    queue = deque()
    for i in edges:
        if not visited[i] and distances[i] <= tolerance ** 2:
            queue.append(i)
            visited[i] = 1
    while queue:
        i = queue.popleft()
        distance = distances[i] ** .5
        alpha[i] = round(255 * clamp((distance - .57 * tolerance) / (.43 * tolerance)))
        neighbors = []
        if i % width:
            neighbors.append(i - 1)
        if i % width != width - 1:
            neighbors.append(i + 1)
        if i >= width:
            neighbors.append(i - width)
        if i + width < len(pixels):
            neighbors.append(i + width)
        for neighbor in neighbors:
            if not visited[neighbor] and distances[neighbor] <= tolerance ** 2:
                visited[neighbor] = 1
                queue.append(neighbor)
    if sum(value >= 128 for value in alpha) < .035 * len(alpha):
        return None
    return Image.frombytes("L", image.size, bytes(alpha))


def main_component(mask):
    """Keep the main person and a narrow soft fringe around the model matte."""
    width, height = mask.size
    remaining = bytearray(mask.point(lambda value: int(value >= 105)).tobytes())
    best = []
    seed = remaining.find(b"\x01")
    while seed >= 0:
        remaining[seed] = 0
        component = [seed]
        for i in component:
            neighbors = (i - 1 if i % width else -1,
                         i + 1 if i % width != width - 1 else -1,
                         i - width if i >= width else -1,
                         i + width if i + width < len(remaining) else -1)
            for neighbor in neighbors:
                if neighbor >= 0 and remaining[neighbor]:
                    remaining[neighbor] = 0
                    component.append(neighbor)
        if len(component) > len(best):
            best = component
        seed = remaining.find(b"\x01", seed + 1)
    if not best:
        return mask
    selected = bytearray(width * height)
    for i in best:
        selected[i] = 255
    fringe = Image.frombytes("L", mask.size, bytes(selected)).filter(ImageFilter.MaxFilter(5))
    return ImageChops.multiply(mask, fringe)


@lru_cache(maxsize=2)
def person_session(model):
    from rembg import new_session

    return new_session(model, providers=["CPUExecutionProvider"])


def person_mask(photo, model):
    """Return a soft, aligned matte for the main subject."""
    try:
        from rembg import remove

        matte = remove(photo.convert("RGB"), session=person_session(model), only_mask=True).convert("L")
    except ImportError as error:
        raise ValueError("Install the optional masking requirements to use person detection.") from error
    return main_component(matte.resize(photo.size, Image.Resampling.BILINEAR))


ASPECTS = {"original": None, "1:1": 1, "4:5": 4 / 5, "3:2": 3 / 2, "16:9": 16 / 9, "9:16": 9 / 16}


def prepare(path, mode, mask_path, key, tolerance, model, padding, *, aspect=None):
    with Image.open(path) as raw:
        photo = ImageOps.exif_transpose(raw).convert("RGBA")
    if mask_path:
        with Image.open(mask_path) as source:
            mask = ImageOps.exif_transpose(source).convert("L")
        if mask.size != photo.size:
            raise ValueError(f"mask size {mask.size} must match oriented photo size {photo.size}")
        photo.putalpha(ImageChops.multiply(photo.getchannel("A"), mask))
    original_ratio = photo.width / photo.height
    ratio = (ASPECTS[aspect] or original_ratio) if aspect else 1
    photo.thumbnail((640, 640), Image.Resampling.LANCZOS)
    alpha = photo.getchannel("A")
    has_alpha = alpha.getextrema()[0] < 235
    if not mask_path and mode not in ("keep", "alpha") and (not has_alpha or mode in ("key", "person")):
        matte = edge_matte(photo, key, tolerance) if mode != "person" else None
        if matte is None and mode == "key":
            raise ValueError("could not find a matching edge-connected backdrop; adjust --key or --tolerance")
        if matte is None:
            matte = person_mask(photo, model)
        photo.putalpha(ImageChops.multiply(alpha, matte.resize(photo.size, Image.Resampling.BILINEAR)))
    if mode == "keep" and not mask_path and aspect:
        if aspect == "original":
            return photo
        width = min(photo.width, max(1, round(photo.height * ratio)))
        height = min(photo.height, max(1, round(photo.width / ratio)))
        left, top = (photo.width - width) // 2, (photo.height - height) // 2
        return photo.crop((left, top, left + width, top + height))
    bounds = photo.getchannel("A").point(lambda value: 255 if value >= 24 else 0).getbbox()
    if bounds is None:
        raise ValueError("foreground mask is empty")
    subject = photo.crop(bounds)
    inner_width = max(subject.width, round(subject.height * ratio))
    inner_height = max(subject.height, round(subject.width / ratio))
    width = inner_width + 2 * round(inner_width * padding / (1 - 2 * padding))
    height = inner_height + 2 * round(inner_height * padding / (1 - 2 * padding))
    frame = Image.new("RGBA", (width, height))
    frame.paste(subject, ((width - subject.width) // 2, (height - subject.height) // 2))
    return frame
