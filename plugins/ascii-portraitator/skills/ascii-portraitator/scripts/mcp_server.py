"""Expose the local renderer as two Model Context Protocol tools."""
import argparse
import base64
from io import BytesIO
import json
from pathlib import Path
from tempfile import mkdtemp
from typing import Annotated, Literal

from mcp.server.fastmcp import FastMCP
from mcp.types import CallToolResult, ImageContent, TextContent
from PIL import Image
from pydantic import AfterValidator, BaseModel, Field

from contact_sheet import DEFAULT_GRID_STYLES, render_grid as render_grid_image
from matte import prepare
from palette import PALETTE_PATH, color, read_palettes, resolve_palette
from styles import STYLE_NAMES, STYLES, render

def check_style(value):
    if value not in STYLES:
        raise ValueError(f"Unknown style. Choose from {', '.join(STYLE_NAMES)}.")
    return value


Style = Annotated[str, AfterValidator(check_style), Field(json_schema_extra={"enum": list(STYLE_NAMES)})]


class RenderOptions(BaseModel):
    preset: str | None = Field(default=None, description="Palette preset, for example white-on-purple.")
    background: str | None = None
    ink: str | None = None
    accent: str | None = None
    matte: Literal["auto", "alpha", "key", "person", "keep"] = "auto"
    mask: str | None = Field(default=None, description="Optional aligned white-on-black mask within the workspace.")
    key: str | None = Field(default=None, description="Source screen color when using the key matte.")
    model: Literal["u2netp", "isnet-general-use"] = "isnet-general-use"
    padding: float = Field(default=.045, ge=0, le=.30)
    columns: int | None = Field(default=None, ge=24, le=320, description="Override the number of cells per row.")
    aspect: Literal["original", "1:1", "4:5", "3:2", "16:9", "9:16"] | None = None
    color_mode: Literal["palette", "photo", "photo-palette"] = "palette"
    palette_size: int = Field(default=8, ge=2, le=16, description="Number of swatches in photo-palette mode.")
    preview: bool = Field(default=True, description="Include a small image preview in the tool result.")


def photo_path(workspace, filename):
    candidate = (workspace / filename).resolve()
    if not candidate.is_relative_to(workspace) or not candidate.is_file():
        raise ValueError("Choose an existing image file within the configured portrait workspace.")
    return candidate


def frame_and_palette(workspace, photo, options):
    registry = read_palettes(PALETTE_PATH)
    aliases = registry.get("aliases", {})
    preset = options.preset or registry["default"]
    palette = resolve_palette(registry, preset, options.background, options.ink, options.accent)
    if options.matte == "key" and not options.key:
        raise ValueError("A source background color is required for the key matte.")
    frame = prepare(
        photo_path(workspace, photo),
        options.matte,
        photo_path(workspace, options.mask) if options.mask else None,
        color(options.key, aliases) if options.key else None,
        55,
        options.model,
        options.padding,
        aspect=options.aspect,
    )
    return frame, palette, preset


def result_for(workspace, image, filename, styles, preset, preview):
    output = workspace / "portraits"
    output.mkdir(exist_ok=True)
    if not output.resolve().is_relative_to(workspace):
        raise ValueError("The portraits folder must be inside the configured workspace.")
    run = Path(mkdtemp(prefix="render-", dir=output))
    path = run / filename
    metadata = {
        "path": str(path),
        "width": image.width,
        "height": image.height,
        "styles": list(styles),
        "preset": preset,
    }
    content = [TextContent(type="text", text=json.dumps(metadata))]
    temporary = path.with_suffix(".tmp")
    try:
        if preview:
            thumbnail = image.copy()
            thumbnail.thumbnail((768, 768), Image.Resampling.LANCZOS)
            with BytesIO() as data:
                thumbnail.save(data, format="PNG")
                content.append(ImageContent(type="image", mimeType="image/png",
                                            data=base64.b64encode(data.getvalue()).decode("ascii")))
        image.save(temporary, format="PNG", optimize=True)
        temporary.replace(path)
    except Exception:
        temporary.unlink(missing_ok=True)
        run.rmdir()
        raise
    return CallToolResult(content=content, structuredContent=metadata)


def make_server(workspace):
    server = FastMCP("ASCII Portraitator")

    @server.tool()
    def render_portrait(
        photo: Annotated[str, Field(description="Path to a photo within the configured workspace.")],
        style: Style = "dither",
        size: Annotated[int, Field(ge=200, le=5000)] = 2000,
        options: RenderOptions | None = None,
    ) -> CallToolResult:
        """Save a portrait PNG in the chosen style and aspect ratio."""
        options = options or RenderOptions()
        if options.columns is not None and options.columns > size:
            raise ValueError("Cell density cannot exceed the PNG width in pixels.")
        frame, palette, preset = frame_and_palette(workspace, photo, options)
        image, _ = render(frame, style, palette, size, options.columns or min(STYLES[style], size),
                          color_mode=options.color_mode, palette_size=options.palette_size)
        return result_for(workspace, image, f"portrait-{style}.png", [style], preset, options.preview)

    @server.tool()
    def render_grid(
        photo: Annotated[str, Field(description="Path to a photo within the configured workspace.")],
        styles: Annotated[list[Style] | None, Field(min_length=6, max_length=6)] = None,
        options: RenderOptions | None = None,
    ) -> CallToolResult:
        """Save one 4096 by 2833 PNG with six styles in the specified order."""
        selected = styles or list(DEFAULT_GRID_STYLES)
        if len(set(selected)) != 6:
            raise ValueError("Choose six distinct styles.")
        options = options or RenderOptions()
        frame, palette, preset = frame_and_palette(workspace, photo, options)
        image = render_grid_image(frame, palette, selected, columns=options.columns,
                                  color_mode=options.color_mode, palette_size=options.palette_size)
        return result_for(workspace, image, "portrait-3x2-4k.png", selected, preset, options.preview)

    return server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", type=Path, required=True, help="directory containing photos and render outputs")
    args = parser.parse_args()
    workspace = args.workspace.expanduser().resolve()
    if not workspace.is_dir():
        parser.error("--workspace must be an existing directory")
    make_server(workspace).run(transport="stdio")


if __name__ == "__main__":
    main()
